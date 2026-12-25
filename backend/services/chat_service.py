from backend.models.chat import valid_chat_options
import base64
import os
import tempfile
import threading
import time
import uuid
from pathlib import Path
from backend import core


from backend.services.chat_stream import ChatStream


class ChatService(ChatStream):
    def _prepare_attachments(self, attachments):
        images, image_names, files = [], [], []
        attachments = attachments or []
        if not isinstance(attachments, list):
            raise RuntimeError("Некорректный список вложений.")
        total_bytes = 0
        for item in attachments:
            if not isinstance(item, dict):
                raise RuntimeError("Некорректное вложение.")
            name = Path(str(item.get("name") or "файл")).name[:240]
            kind = item.get("kind")
            if kind not in ("file_text", "text", "image"):
                raise RuntimeError("Неизвестный тип вложения.")
            if kind == "file_text":
                content = str(item.get("text") or "")
                if len(content) > core.MAX_ATTACH_CHARS:
                    content = content[:core.MAX_ATTACH_CHARS] + "\n[... файл обрезан ...]"
                total_bytes += len(content.encode("utf-8"))
                if total_bytes > self.MAX_TOTAL_ATTACHMENT_BYTES:
                    raise RuntimeError("Превышен суммарный размер вложений.")
                files.append({"name": name, "content": content})
                continue

            encoded = item.get("data") or ""
            if not isinstance(encoded, str):
                raise RuntimeError(f"Некорректные данные файла «{name}».")
            # Check the encoded length first so an oversized payload is rejected before
            # allocating its decoded copy.
            padding = 2 if encoded.endswith("==") else 1 if encoded.endswith("=") else 0
            estimated_bytes = max(0, (len(encoded) * 3) // 4 - padding)
            if estimated_bytes > self.MAX_ATTACHMENT_BYTES:
                raise RuntimeError(f"Файл «{name}» больше {self.MAX_ATTACHMENT_BYTES // 2**20} МБ.")
            total_bytes += estimated_bytes
            if total_bytes > self.MAX_TOTAL_ATTACHMENT_BYTES:
                raise RuntimeError(f"Суммарный размер вложений не должен превышать {self.MAX_TOTAL_ATTACHMENT_BYTES // 2**20} МБ.")
            try:
                raw = base64.b64decode(encoded, validate=True)
            except Exception:
                raise RuntimeError(f"Файл «{name}» повреждён или имеет неверный формат данных.")
            if len(raw) > self.MAX_ATTACHMENT_BYTES:
                raise RuntimeError(f"Файл «{name}» больше {self.MAX_ATTACHMENT_BYTES // 2**20} МБ.")

            if kind == "image":
                images.append(base64.b64encode(raw).decode("ascii"))
                image_names.append(name)
            else:
                suffix = Path(name).suffix.lower()
                if suffix not in (".pdf", ".docx"):
                    suffix = ".txt"
                with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                    tmp.write(raw)
                    temp_path = tmp.name
                try:
                    content = core.read_attachment_text(temp_path)
                finally:
                    try:
                        os.unlink(temp_path)
                    except OSError:
                        pass
                if len(content) > core.MAX_ATTACH_CHARS:
                    content = content[:core.MAX_ATTACH_CHARS] + "\n[... файл обрезан ...]"
                files.append({"name": name, "content": content})
        return images, image_names, files

    def _plain_history(self, history):
        plain = []
        for message in history:
            content = message.get("content") or ""
            attached = message.get("files") or []
            if attached:
                parts = [content] if content.strip() else ["Расскажи кратко, что в этом файле."]
                for file_item in attached:
                    name = file_item.get("name") or "файл"
                    parts.append(
                        f"--- файл: {name} ---\n{file_item.get('content') or ''}\n--- конец файла ---"
                    )
                content = "\n\n".join(parts)
            item = {"role": message["role"], "content": content}
            if message.get("images"):
                item["images"] = message["images"]
            plain.append(item)
        return plain

    def _release_task(self, task_id):
        with self._lock:
            self._tasks.pop(task_id, None)
            self._task_chats.pop(task_id, None)

    def _chat_busy(self, chat_id):
        with self._lock:
            return any(c == chat_id for c in self._task_chats.values())

    def _cancel_chat_tasks(self, chat_ids):
        """Stop generations belonging to the deleted chats."""
        with self._lock:
            for task_id, owner in self._task_chats.items():
                if owner in chat_ids:
                    event = self._tasks.get(task_id)
                    if event:
                        event.set()

    def send_message(self, payload):
        if not isinstance(payload, dict) or any(
            key in payload and not isinstance(payload[key], str)
            for key in ("model", "content", "picker_model")
        ) or not isinstance(payload.get("attachments", []), list):
            return {"ok": False, "error": "Некорректный формат сообщения."}
        model = (payload.get("model") or "").strip()
        content = (payload.get("content") or "").strip()
        attachments = payload.get("attachments") or []
        picker_model = payload.get("picker_model") or model
        options = payload.get("generation_options")
        if options is not None and not valid_chat_options(options):
            return {"ok": False, "error": "Некорректные настройки чата."}
        style = payload.get("regenerate_style", "")
        custom = payload.get("regenerate_hint", "")
        if (not isinstance(style, str) or style not in ("", "custom", *core.REGEN_TEXT)
                or not isinstance(custom, str) or len(custom) > 2000):
            return {"ok": False, "error": "Некорректный вариант повторной генерации."}
        retry = (style, custom if style == "custom" else "")
        mock_config = dict(self.developer_settings)
        mock_mode = mock_config.get("mock_mode") is True
        if mock_mode:
            model = "__kernelai_developer_mock__"
        elif mock_config.get("force_offline"):
            return {"ok": False, "error": "Включён автономный режим."}
        elif not model:
            return {"ok": False, "error": "Сначала выберите модель."}
        if not content and not attachments:
            return {"ok": False, "error": "Введите сообщение или прикрепите файл."}
        if len(content) > self.MAX_HISTORY_ITEM_CHARS:
            return {"ok": False, "error": "Сообщение слишком большое (максимум 200 000 символов)."}

        # The slot is reserved atomically BEFORE anything slow happens, so two quick requests
        # (double click, repeated Enter) can never start two generations at the same time.
        chat_id = payload.get("chat_id") or uuid.uuid4().hex
        task_id = uuid.uuid4().hex
        stop_event = threading.Event()
        with self._lock:
            if self._tasks:
                return {"ok": False, "error": "Уже идёт генерация. Дождитесь её завершения или остановите её."}
            self._tasks[task_id] = stop_event
            self._task_chats[task_id] = chat_id

        started_worker = False
        try:
            try:
                images, image_names, files = self._prepare_attachments(attachments)
            except Exception as exc:
                return {"ok": False, "error": str(exc)}

            history = payload.get("history") or []
            if not isinstance(history, list) or len(history) >= self.MAX_HISTORY_MESSAGES:
                return {"ok": False, "error": "Чат слишком длинный. Начните новый разговор или удалите старые сообщения."}
            history_chars = 0
            history_image_bytes = 0
            for entry in history:
                if (not isinstance(entry, dict) or entry.get("role") not in ("user", "assistant")
                        or not isinstance(entry.get("content", ""), str)
                        or len(entry.get("content", "")) > self.MAX_HISTORY_ITEM_CHARS):
                    return {"ok": False, "error": "История чата содержит некорректное или слишком большое сообщение."}
                history_chars += len(entry.get("content", ""))
                for file_item in entry.get("files") or []:
                    if not isinstance(file_item, dict) or not isinstance(file_item.get("content", ""), str):
                        return {"ok": False, "error": "История чата содержит некорректное вложение."}
                    history_chars += len(file_item.get("content", ""))
                images_in_entry = entry.get("images") or []
                if not isinstance(images_in_entry, list) or any(not isinstance(image, str) for image in images_in_entry):
                    return {"ok": False, "error": "История чата содержит некорректное изображение."}
                history_image_bytes += sum(len(image) * 3 // 4 for image in images_in_entry)
                if history_chars > self.MAX_HISTORY_TEXT_CHARS or history_image_bytes > self.MAX_CHAT_IMAGE_BYTES:
                    return {"ok": False, "error": "История чата превысила лимит хранения. Удалите старые сообщения или начните новый чат."}
            history = list(history)
            user_message = {"role": "user", "content": content}
            if images:
                user_message["images"] = images
                user_message["image_names"] = image_names
            if files:
                user_message["files"] = files
            if not content and images and not files:
                user_message["content"] = "Опиши, что на изображении."
            history.append(user_message)

            # Create/update the conversation immediately. This guarantees the user turn
            # survives even if Ollama errors or the app is closed while generating.
            # _save_chat is transactional: on failure nothing changes in memory or on disk.
            try:
                replacing = payload.get("replace_branch") is True and bool(payload.get("chat_id"))
                with self._lock:
                    if payload.get("chat_id") and not any(c.get("id") == chat_id for c in self.chats):
                        return {"ok": False, "error": "Чат больше не существует."}
                    if not replacing:
                        chat_id = self._save_chat(chat_id, picker_model, history, generation_options=options)
            except Exception as exc:
                core.log_error("save chat before generation", exc)
                return {"ok": False, "error": f"Не удалось сохранить чат: {exc}"}

            with self._lock:
                self._task_chats[task_id] = chat_id
            settings = {**self.settings, **(options or {})}
            if options and "context_mode" not in options:
                settings["context_mode"] = core.normalize_context_mode(None, options["num_ctx_label"])
            threading.Thread(
                target=self._chat_worker,
                args=(task_id, stop_event, model, history, chat_id, mock_config, options, replacing, settings, retry),
                daemon=True
            ).start()
            started_worker = True
            return {"ok": True, "task_id": task_id, "chat_id": chat_id, "user_message": user_message}
        finally:
            if not started_worker:
                self._release_task(task_id)

    def _mock_chat_stream(self, task_id, stop_event, history, config):
        if config.get("mock_failure") is True:
            raise RuntimeError("Тестовая ошибка генерации (режим разработчика).")
        user = next((item for item in reversed(history) if item.get("role") == "user"), {})
        message = user.get("content") or "[сообщение содержит только вложения]"
        files = [item.get("name", "файл") for item in (user.get("files") or [])]
        files.extend(user.get("image_names") or [])
        template = config.get("mock_response") or ""
        if template:
            response = template.replace("{message}", message).replace("{files}", ", ".join(files))
        else:
            response = "Тестовый ответ без Ollama.\n\nПолучено сообщение: " + message
            if files:
                response += "\n\nВложения: " + ", ".join(files)
        response = response[:self.MAX_GENERATED_CHARS]
        delay = max(0, min(int(config.get("mock_delay_ms", 0)), 60000)) / 1000
        if delay and stop_event.wait(delay):
            return ""
        if stop_event.is_set():
            return ""
        if response:
            self._emit("chat_chunk", {"task_id": task_id, "text": response})
        return response

    def _chat_worker(self, task_id, stop_event, model, history, chat_id, mock_config=None, generation_options=None, replacing=False,
                     settings=None, retry=("", "")):
        meta = {}
        started = time.time()
        answer = ""
        speed = None
        try:
            if mock_config and mock_config.get("mock_mode") is True:
                self._emit("chat_stage", {"task_id": task_id, "stage": "Режим разработчика: тестовый ответ"})
                answer = self._mock_chat_stream(task_id, stop_event, history, mock_config)
                reported = 0
            else:
                if not core.is_running() and not core.start_ollama():
                    raise RuntimeError("Ollama не запущена. Установите или запустите Ollama.")
                if core.model_loaded(model) is False:
                    self._emit("chat_stage", {"task_id": task_id, "stage": "Загружаю модель в память"})
                else:
                    self._emit("chat_stage", {"task_id": task_id, "stage": "Анализирую запрос"})
                answer, speed, reported = self._generate_chat(
                    task_id, stop_event, model, history, settings or self.settings, retry, meta)
            elapsed = round(time.time() - started, 2)
            assistant = {"role": "assistant", "content": answer, "elapsed": elapsed,
                         "context_tokens": reported, **meta}
            if history and history[-1].get("role") == "user" and (answer or not stop_event.is_set()):
                history.append(assistant)

            # create=False: if the chat was deleted while the model was answering, it must NOT
            # be brought back. model=None: keep the model the user may have switched to meanwhile.
            chat_deleted = False
            save_error = None
            try:
                if replacing and stop_event.is_set():
                    # An interrupted retry/edit must not replace the previous branch.
                    saved_id = chat_id
                else:
                    saved_id = self._save_chat(chat_id, None, history, create=False,
                                               generation_options=generation_options if replacing else None)
                if saved_id is None:
                    chat_deleted = True
                else:
                    chat_id = saved_id
            except Exception as exc:
                core.log_error("save answer", exc)
                save_error = str(exc)

            # free the slot before the interface hears that generation has finished
            self._release_task(task_id)
            self._emit("chat_done", {
                "task_id": task_id, "chat_id": chat_id, "answer": answer,
                "speed": speed, "branch_preserved": replacing and stop_event.is_set(),
                "stopped": stop_event.is_set(),
                "elapsed": elapsed, **meta,
                "context_tokens": reported,
                "chat_deleted": chat_deleted,
                "save_error": save_error
            })
        except Exception as exc:
            core.log_error("запрос к модели", exc)
            self._release_task(task_id)
            self._emit("chat_error", {"task_id": task_id, "chat_id":chat_id, "error": core.friendly_error(str(exc))})
        finally:
            with self._lock:
                self._task_responses.pop(task_id, None)
            self._release_task(task_id)

    def stop_generation(self, task_id):
        with self._lock:
            event = self._tasks.get(task_id)
            response = self._task_responses.get(task_id)
        if event:
            event.set()
            # Closing the active response interrupts a stalled stream read on supported
            # urllib/HTTPResponse implementations; the worker then saves the partial answer.
            if response is not None:
                try:
                    response.close()
                except Exception:
                    pass
            return {"ok": True}
        return {"ok": False}
