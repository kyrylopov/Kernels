"""Streaming, request budgeting and compatibility with local Ollama models."""
import json
import re
import time
import urllib.error

from backend import core

_THINK_DEFAULT = object()
_NO_RETRY = object()
_THINK_ORDER = ("low", "medium", "high", "xhigh", "max")
MAX_HTTP_ERROR_BODY = 800
MAX_HTTP_ERROR_DETAIL = 400


def _read_http_error_body(exc, limit=MAX_HTTP_ERROR_BODY):
    """Read at most `limit` characters from an HTTPError body; never raise."""
    try:
        raw = exc.read(limit + 1)
    except Exception:
        return ""
    if isinstance(raw, str):
        text = raw
    elif isinstance(raw, (bytes, bytearray)):
        text = bytes(raw).decode("utf-8", errors="replace")
    else:
        text = str(raw or "")
    return text[:limit]


def _clean_http_error_detail(text):
    """Make an Ollama error safe to show: no secrets, control codes or paths."""
    value = str(text or "")
    if not value.strip():
        return ""
    try:
        data = json.loads(value)
    except Exception:
        data = None
    if isinstance(data, dict):
        for key in ("error", "message"):
            if data.get(key) is not None:
                value = str(data[key])
                break
        else:
            value = json.dumps(data, ensure_ascii=False)
    elif isinstance(data, str):
        value = data
    value = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", value)
    value = "".join(ch if ch in "\n\t" or ord(ch) >= 32 else " " for ch in value)
    value = core.redact_secrets(value)
    value = re.sub(r"\s+", " ", value).strip()
    # Never leak a local path. The greedy drive-letter rule also removes the
    # rest of that line, which is safer than leaving a partial path behind.
    value = re.sub(r"(?i)(?:file:///)?[A-Z]:[/\\][^\r\n\"'<>|]*", "<путь>", value)
    value = re.sub(r"\S*\\\S*", "<путь>", value)
    if len(value) > MAX_HTTP_ERROR_DETAIL:
        value = value[:MAX_HTTP_ERROR_DETAIL].rstrip() + " …"
    return value


def _ollama_http_error(exc, body_text=None):
    """Turn an HTTPError into a concise RuntimeError with Ollama's own detail."""
    text = _read_http_error_body(exc) if body_text is None else body_text
    detail = _clean_http_error_detail(text)
    if exc.code == 500:
        message = "Ollama вернула внутреннюю ошибку сервера"
    else:
        message = f"Ollama вернула ошибку {exc.code}"
    if detail:
        message += ". Подробности: " + detail
    elif exc.code == 500:
        message += " (HTTP 500)."
    elif getattr(exc, "reason", None):
        message += f" ({exc.reason})."
    else:
        message += "."
    return RuntimeError(message)


class ThinkFilter:
    """Stateful streaming filter for  thinking blocks embedded in content.

    The filter keeps its state between chunks, so tags split across chunks are
    handled correctly. Normal text is never lost. Fenced code blocks and inline
    code are treated as literal text, so a model discussing " thinking" in a
    code example does not lose its answer. This is a heuristic: a plain-text
    mention outside code formatting is indistinguishable from a real tag.
    """
    _OPEN_TAGS = ("<think>", "<thinking>")
    _CLOSE_TAGS = ("</think>", "</thinking>")

    def __init__(self, keep_thinking=False):
        self.keep_thinking = bool(keep_thinking)
        self._pending = ""
        self._in_thinking = False
        self._fence = False
        self._inline_code = False
        self.saw_thinking = False

    @staticmethod
    def _match(text, tags):
        low = text.lower()
        for tag in tags:
            if low.startswith(tag):
                return tag
        return None

    @staticmethod
    def _could_be(text, tags):
        low = text.lower()
        return any(tag.startswith(low) for tag in tags)

    def feed(self, chunk):
        self._pending += str(chunk or "")
        out = []
        while self._pending:
            if self._in_thinking:
                if self._step_thinking(out):
                    break
            else:
                if self._step_normal(out):
                    break
        return "".join(out)

    def flush(self):
        out = []
        if self._in_thinking:
            if self.keep_thinking:
                if self._pending:
                    out.append(self._pending)
                out.append("</think>")
            self._pending = ""
            self._in_thinking = False
            return "".join(out)
        if self._pending:
            out.append(self._pending)
            self._pending = ""
        return "".join(out)

    def _step_normal(self, out):
        text = self._pending
        indexes = [index for index in (text.find("<"), text.find("`")) if index != -1]
        if not indexes:
            out.append(text)
            self._pending = ""
            return False
        index = min(indexes)
        if index:
            out.append(text[:index])
            self._pending = text[index:]
            return False
        if text.startswith("<"):
            tag = self._match(text, self._OPEN_TAGS)
            if tag is not None:
                if self._fence or self._inline_code:
                    out.append(text[:len(tag)])
                    self._pending = text[len(tag):]
                    return False
                self._pending = text[len(tag):]
                self._in_thinking = True
                self.saw_thinking = True
                if self.keep_thinking:
                    out.append(self._OPEN_TAGS[0])
                return False
            if self._could_be(text, self._OPEN_TAGS):
                return True
            out.append("<")
            self._pending = text[1:]
            return False
        run = len(text) - len(text.lstrip("`"))
        if run == len(text) and run < 3:
            return True
        if run >= 3:
            self._fence = not self._fence
            out.append(text[:3])
            self._pending = text[3:]
            return False
        if self._fence:
            out.append(text[:run])
        else:
            self._inline_code = not self._inline_code
            out.append(text[:run])
        self._pending = text[run:]
        return False

    def _step_thinking(self, out):
        text = self._pending
        index = text.find("<")
        if index == -1:
            if self.keep_thinking:
                out.append(text)
            self._pending = ""
            return False
        if index:
            if self.keep_thinking:
                out.append(text[:index])
            self._pending = text[index:]
            return False
        tag = self._match(text, self._CLOSE_TAGS)
        if tag is not None:
            self._pending = text[len(tag):]
            self._in_thinking = False
            if self.keep_thinking:
                out.append("</think>")
            return False
        if self._could_be(text, self._CLOSE_TAGS):
            return True
        if self.keep_thinking:
            out.append("<")
        self._pending = text[1:]
        return False


class ChatStream:
    @staticmethod
    def _strip_think_tags(text):
        """Remove model 'thinking' blocks from a complete text (non-streaming helper)."""
        if not text:
            return text
        think_filter = ThinkFilter(keep_thinking=False)
        return think_filter.feed(text) + think_filter.flush()

    @staticmethod
    def _generation_status(done_reason, eval_count, num_predict, char_limit_hit=False):
        """Return (truncated, reason) without treating a missing done_reason as proof."""
        if char_limit_hit:
            return True, "char_limit"
        if done_reason == "length":
            return True, "num_predict"
        if done_reason:
            return False, None
        if (isinstance(eval_count, int) and isinstance(num_predict, int)
                and num_predict > 0 and eval_count >= num_predict):
            return True, "num_predict_evidence"
        return False, None

    @staticmethod
    def _cheaper_think_value(current, options):
        """Pick one cheaper value that this exact model declares, or _NO_RETRY."""
        values = (options or {}).get("values") or []
        if current is False or not values:
            return _NO_RETRY
        if False in values:
            return False
        strings = [value for value in values if isinstance(value, str)]
        known = [value for value in strings if value in _THINK_ORDER]
        if not known:
            return _NO_RETRY
        current_rank = _THINK_ORDER.index(current) if current in _THINK_ORDER else len(_THINK_ORDER)
        cheaper = [value for value in known if _THINK_ORDER.index(value) < current_rank]
        if cheaper:
            return min(cheaper, key=_THINK_ORDER.index)
        if current not in _THINK_ORDER:
            return min(known, key=_THINK_ORDER.index)
        return _NO_RETRY

    def _chat_body(self, model, messages, extra=None, think=_THINK_DEFAULT, meta=None, generation_options=None):
        settings = {**self.settings, **(generation_options or {})}
        show_thinking = bool(settings.get("show_thinking"))
        custom_prompt = str(settings.get("system_prompt") or "").strip()
        if custom_prompt:
            sys_content = custom_prompt
        else:
            sys_content = (
                "Отвечай сразу по существу, без вступлений вроде "
                "«Хорошо, я буду отвечать на русском». "
                "Пиши на том же языке, на котором написан запрос пользователя."
            )
            if not show_thinking:
                sys_content += " Не раскрывай цепочку рассуждений и не используй теги <think>."
        sys_msg = {"role": "system", "content": sys_content}
        if not messages or messages[0].get("role") != "system":
            messages = [sys_msg] + list(messages)
        try:
            num_predict = int(settings.get("num_predict") or 4096)
        except (TypeError, ValueError):
            num_predict = 4096
        num_predict = max(256, min(65536, num_predict))
        selected_context = settings.get("num_ctx_label", "Авто (по умолчанию)")
        context_mode = core.normalize_context_mode(settings.get("context_mode"), selected_context)
        if context_mode == "manual":
            context_limit = core.CTX_OPTIONS.get(selected_context, 0) or 32768
            context_limit = min(context_limit, core.CONTEXT_MAX)
        elif context_mode == "max":
            advertised = core.model_context_limit(model)
            if not advertised:
                raise RuntimeError(
                    "Не удалось определить максимум контекста модели. "
                    "Выберите «Авто» или «Вручную» в настройках.")
            context_limit = min(advertised, core.CONTEXT_MAX)
        else:
            prompt_tokens = sum(
                core.estimate_tokens_text(message.get("content") or "")
                + 800 * len(message.get("images") or [])
                for message in messages
            )
            context_limit, required = core.auto_context_limit(prompt_tokens, num_predict)
            if required > context_limit:
                raise RuntimeError(
                    "Сообщение слишком большое для автоматического лимита 1 048 576 токенов. "
                    "Разделите файл или выберите меньше текста."
                )
        # Reserve space for the actual user turn even on a small manual context.
        num_predict = min(num_predict, max(256, context_limit - 2048))
        stats = {}
        messages = self._trim_context_history(
            messages, context_limit, reserve=num_predict + 1024, stats=stats)
        body = {
            "model": model,
            "messages": messages,
            "stream": True,
            "keep_alive": core.KEEP_ALIVE_OPTIONS.get(settings.get("keep_alive"), "15m"),
        }
        think_value = show_thinking if think is _THINK_DEFAULT else think
        if think_value is not None:
            # Ollama's system prompt alone cannot disable reasoning on models such
            # as Qwen3/Qwen4, so the level is sent in the API request as well.
            body["think"] = think_value
        options = {}
        options["num_ctx"] = context_limit
        temp = core.CREATIVITY.get(
            settings.get("creativity", "Сбалансированно")
        )
        if temp is not None:
            options["temperature"] = temp
        options["num_predict"] = num_predict
        if extra:
            options.update(extra)
        if options:
            body["options"] = options
        if meta is not None:
            meta.update({
                "context_limit": context_limit,
                "num_predict": num_predict,
                "context_mode": context_mode,
                "history_trimmed": bool(stats.get("trimmed")),
                "history_dropped": int(stats.get("dropped") or 0),
            })
        return body

    def _open_chat_stream(self, body):
        """Open the streaming request, degrading an unsupported think value."""
        while True:
            try:
                return core.ollama_request(
                    "/api/chat", data=json.dumps(body).encode("utf-8"), timeout=3600)
            except urllib.error.HTTPError as exc:
                text = _read_http_error_body(exc)
                if exc.code == 400 and "think" in text.lower() and "think" in body:
                    if isinstance(body.get("think"), str):
                        # Older Ollama knows only the boolean form.
                        body["think"] = body["think"] != "low"
                    else:
                        body.pop("think", None)
                    continue
                raise _ollama_http_error(exc, text) from exc

    def _trim_context_history(self, messages, context_limit, reserve=4096, stats=None):
        """Keep recent turns within the context limit chosen for this request."""
        budget = max(1024, context_limit - max(0, int(reserve)))
        system_messages = [message for message in messages if message.get("role") == "system"]
        conversation_messages = [message for message in messages if message.get("role") != "system"]
        result = []
        used = sum(core.estimate_tokens_text(message.get("content") or "") for message in system_messages)
        image_bytes = 0
        if used >= budget:
            raise RuntimeError("Системная инструкция превышает выбранный размер контекста.")
        for message in reversed(conversation_messages):
            cost = core.estimate_tokens_text(message.get("content") or "")
            cost += 800 * len(message.get("images") or [])
            message_image_bytes = sum(len(image) * 3 // 4 for image in (message.get("images") or []))
            if result and image_bytes + message_image_bytes > self.MAX_CONTEXT_IMAGE_BYTES:
                break
            if used + cost > budget:
                if not result:
                    raise RuntimeError(
                        f"Последнее сообщение требует примерно {cost:,} токенов, "
                        f"а выбранный лимит оставляет {budget:,} токенов для текста. "
                        "Выберите «Авто» или увеличьте контекст в настройках."
                    )
                break
            result.append(message)
            used += cost
            image_bytes += message_image_bytes
        if stats is not None:
            stats["trimmed"] = len(result) < len(conversation_messages)
            stats["dropped"] = len(conversation_messages) - len(result)
        return system_messages + list(reversed(result))

    def _stream_chat_once(self, body, task_id, stop_event, show_thinking):
        """Read one Ollama stream, keeping visible content separate from thinking."""
        answer = ""
        visible_answer = ""
        thinking_seen = False
        done_received = False
        done_reason = None
        eval_count = None
        prompt_eval_count = None
        eval_duration = None
        char_limit_hit = False
        thinking_open = False
        think_sent = body.get("think")
        think_filter = ThinkFilter(keep_thinking=show_thinking)
        visible_filter = ThinkFilter(keep_thinking=False)
        with self._open_chat_stream(body) as response:
            think_sent = body.get("think")
            with self._lock:
                self._task_responses[task_id] = response
            try:
                while True:
                    if stop_event.is_set():
                        break
                    line = response.readline(self.MAX_OLLAMA_LINE_BYTES + 1)
                    if not line:
                        break
                    if len(line) > self.MAX_OLLAMA_LINE_BYTES:
                        raise RuntimeError("Ollama вернула слишком большую строку данных.")
                    if stop_event.is_set():
                        break
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        raise RuntimeError(data["error"])
                    message = data.get("message") or {}
                    think_chunk = message.get("thinking") or ""
                    if think_chunk:
                        thinking_seen = True
                        if show_thinking:
                            emit_text = ("" if thinking_open else "<think>") + think_chunk
                            thinking_open = True
                            remaining = self.MAX_GENERATED_CHARS - len(answer)
                            if remaining > 0:
                                if len(emit_text) > remaining:
                                    emit_text = emit_text[:remaining]
                                    char_limit_hit = True
                                answer += emit_text
                                self._emit("chat_chunk", {"task_id": task_id, "text": emit_text})
                            else:
                                char_limit_hit = True
                        else:
                            now = time.time()
                            last = getattr(self, "_last_think_emit", 0)
                            if now - last >= 0.8:
                                self._last_think_emit = now
                                self._emit("chat_stage", {"task_id": task_id, "stage": "Думаю"})
                    chunk = message.get("content") or ""
                    if chunk:
                        if thinking_open:
                            close_tag = "</think>\n\n"
                            answer += close_tag
                            self._emit("chat_chunk", {"task_id": task_id, "text": close_tag})
                            thinking_open = False
                        visible_chunk = visible_filter.feed(chunk)
                        if visible_chunk:
                            visible_answer += visible_chunk
                        chunk = think_filter.feed(chunk)
                        if chunk:
                            remaining = self.MAX_GENERATED_CHARS - len(answer)
                            if remaining <= 0:
                                char_limit_hit = True
                                break
                            if len(chunk) > remaining:
                                chunk = chunk[:remaining]
                                char_limit_hit = True
                                answer += chunk
                                self._emit("chat_chunk", {"task_id": task_id, "text": chunk})
                                break
                            answer += chunk
                            self._emit("chat_chunk", {"task_id": task_id, "text": chunk})
                    if data.get("done") is True:
                        if thinking_open:
                            close_tag = "</think>"
                            answer += close_tag
                            self._emit("chat_chunk", {"task_id": task_id, "text": close_tag})
                            thinking_open = False
                        done_received = True
                        done_reason = data.get("done_reason")
                        eval_count = data.get("eval_count")
                        prompt_eval_count = data.get("prompt_eval_count")
                        eval_duration = data.get("eval_duration")
                        break
            except Exception:
                if not stop_event.is_set():
                    raise
            finally:
                with self._lock:
                    self._task_responses.pop(task_id, None)
        if not done_received and not char_limit_hit and not stop_event.is_set():
            raise RuntimeError("Поток Ollama завершился до получения признака done. Ответ не сохранён как завершённый.")

        tail = think_filter.flush()
        if tail:
            remaining = self.MAX_GENERATED_CHARS - len(answer)
            if remaining > 0:
                if len(tail) > remaining:
                    tail = tail[:remaining]
                    char_limit_hit = True
                answer += tail
                self._emit("chat_chunk", {"task_id": task_id, "text": tail})
            else:
                char_limit_hit = True
        visible_tail = visible_filter.flush()
        if visible_tail:
            visible_answer += visible_tail
        thinking_seen = thinking_seen or think_filter.saw_thinking
        speed = eval_count / (eval_duration / 1e9) if eval_count and eval_duration else None
        reported = ((prompt_eval_count or 0) + (eval_count or 0)) if done_received else None
        return {
            "answer": answer, "visible_answer": visible_answer,
            "thinking_seen": thinking_seen, "done_reason": done_reason,
            "eval_count": eval_count, "prompt_eval_count": prompt_eval_count,
            "speed": speed, "reported": reported,
            "char_limit_hit": char_limit_hit, "think_sent": think_sent,
        }

    def _empty_answer_message(self, result, truncated, reason, retried):
        thinking = bool(result.get("thinking_seen"))
        if reason == "char_limit":
            text = "Ollama завершила запрос: ответ достиг внутреннего лимита длины приложения."
        elif truncated and thinking:
            text = "Ollama завершила запрос без видимого ответа: модель израсходовала лимит ответа на скрытые рассуждения."
        elif thinking:
            text = "Ollama завершила запрос без видимого ответа: модель вернула только скрытые рассуждения."
        else:
            text = "Ollama завершила запрос без ответа: модель не прислала текст."
        if retried:
            text += " Повторная попытка с более экономным режимом мышления тоже не дала ответа."
        elif truncated and thinking:
            text += " Более экономный режим мышления для этой модели недоступен."
        if thinking:
            text += " Снизьте уровень мышления в настройках или выберите другую модель."
        else:
            text += " Повторите запрос или выберите другую модель."
        return text

    def _log_empty_answer(self, model, result, reason, retried, num_predict):
        try:
            core.LOG.error(
                "empty model answer: model=%s done_reason=%s eval_count=%s num_predict=%s "
                "prompt_eval_count=%s think_sent=%r retried=%s thinking_seen=%s truncation=%s",
                core.redact_secrets(model), result.get("done_reason"), result.get("eval_count"), num_predict,
                result.get("prompt_eval_count"), result.get("think_sent"), retried,
                result.get("thinking_seen"), reason)
        except Exception:
            pass


    def _generate_chat(self, task_id, stop_event, model, history, settings, retry, meta):
        messages = self._plain_history(history)
        for message in messages:
            if message["role"] == "assistant":
                message["content"] = self._strip_think_tags(message["content"])
        style, custom = retry
        hint = core.REGEN_TEXT.get(style, custom)
        if hint:
            messages[-1]["content"] += "\n\n" + hint
        extra = {"temperature": core.REGEN_TEMP[style]} if style in core.REGEN_TEMP else {}
        capabilities = core.model_capabilities(model)
        think = None
        if capabilities and "thinking" in capabilities:
            think = core.think_value(settings.get("thinking_level"))
        body = self._chat_body(model, messages, extra, think, meta, settings)
        show_thinking = settings.get("show_thinking") is True
        attempt = 0
        while True:
            if stop_event.is_set():
                return "", None, None
            result = self._stream_chat_once(body, task_id, stop_event, show_thinking)
            truncated, reason = self._generation_status(
                result["done_reason"], result["eval_count"], meta["num_predict"], result["char_limit_hit"])
            if result["visible_answer"].strip() or stop_event.is_set():
                break
            if (not attempt and result["thinking_seen"] and truncated
                    and reason in ("num_predict", "num_predict_evidence")):
                cheaper = self._cheaper_think_value(result["think_sent"], core.model_thinking_options(model))
                if cheaper is not _NO_RETRY:
                    attempt += 1
                    self._emit("chat_stage", {"task_id": task_id, "reset_answer": True,
                                              "stage": "Повторяю с меньшим объёмом рассуждений…"})
                    body = {**body, "think": cheaper}
                    continue
            self._log_empty_answer(model, result, reason, attempt, meta["num_predict"])
            raise RuntimeError(self._empty_answer_message(result, truncated, reason, attempt))
        meta.update(truncated=truncated, truncation_reason=reason, done_reason=result["done_reason"],
                    context_exact=result["eval_count"] is not None and result["prompt_eval_count"] is not None)
        return result["answer"], result["speed"], result["reported"]
