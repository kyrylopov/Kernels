from backend.models.chat import valid_chat_options
import re
import time
import uuid
from backend import core


class ChatRepository:
    def _save_chat(self, chat_id, model, messages, create=True, generation_options=None):
        """Store a conversation. All-or-nothing: if the file cannot be written, memory is rolled back.

        create=False: never (re)create a chat that no longer exists - returns None instead.
        model=None:   keep the model already stored for the chat.
        """
        if not messages:
            return None
        image_bytes = sum(
            max(0, len(image) * 3 // 4)
            for message in messages if isinstance(message, dict)
            for image in (message.get("images") or []) if isinstance(image, str)
        )
        if image_bytes > self.MAX_CHAT_IMAGE_BYTES:
            raise RuntimeError("В этом чате достигнут лимит хранения изображений. Удалите старые сообщения или начните новый чат.")
        other_image_bytes = sum(
            len(image) * 3 // 4
            for chat in self.chats if chat.get("id") != chat_id
            for message in (chat.get("messages") or []) if isinstance(message, dict)
            for image in (message.get("images") or []) if isinstance(image, str)
        )
        if other_image_bytes + image_bytes > self.MAX_TOTAL_STORED_IMAGE_BYTES:
            raise RuntimeError("Достигнут общий лимит хранения изображений. Удалите старые чаты или сообщения.")
        text_chars = sum(
            len(message.get("content") or "")
            + sum(len(file_item.get("content") or "") for file_item in (message.get("files") or []) if isinstance(file_item, dict))
            for message in messages if isinstance(message, dict)
        )
        other_text_chars = sum(
            len(message.get("content") or "")
            + sum(len(file_item.get("content") or "") for file_item in (message.get("files") or []) if isinstance(file_item, dict))
            for chat in self.chats if chat.get("id") != chat_id
            for message in (chat.get("messages") or []) if isinstance(message, dict)
        )
        if other_text_chars + text_chars > self.MAX_TOTAL_STORED_TEXT_CHARS:
            raise RuntimeError("Достигнут общий лимит хранения истории. Удалите старые чаты или сообщения.")
        with self._lock:
            if not chat_id:
                chat_id = uuid.uuid4().hex
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            old_chats = list(self.chats)
            old_state = dict(chat) if chat is not None else None
            if chat is None:
                if not create:
                    return None
                first = next((m.get("content", "") for m in messages if m.get("role") == "user"), "Чат")
                title = " ".join(first.split())
                chat = {"id": chat_id, "title": title[:48] + ("…" if len(title) > 48 else "")}
                self.chats.append(chat)
            if generation_options is not None:
                chat["generation_options"] = generation_options
            chat["messages"] = list(messages)
            if model is not None:
                chat["model"] = model
            chat["updated"] = time.time()
            self.chats.sort(key=lambda c: c.get("updated", 0), reverse=True)
            if not core.save_chats(self.chats):
                self.chats = old_chats
                if old_state is not None:
                    chat.clear()
                    chat.update(old_state)
                raise OSError(f"Не удалось записать файл истории: {core.chats_path()}")
        self._emit("history_changed", self.chats)
        return chat_id

    def rename_chat(self, chat_id, title):
        title = (title or "").strip()[:80]
        if not title:
            return {"ok": False, "error": "Название не может быть пустым."}
        with self._lock:
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            had_title = "title" in chat
            old_title = chat.get("title")
            chat["title"] = title
            if not core.save_chats(self.chats):
                if had_title:
                    chat["title"] = old_title
                else:
                    chat.pop("title", None)
                return {"ok": False, "error": "Не удалось сохранить новое название: история не записалась на диск."}
        self._emit("history_changed", self.chats)
        return {"ok": True}

    def set_chat_options(self, chat_id, options):
        if not valid_chat_options(options):
            return {"ok": False, "error": "Некорректные настройки чата."}
        with self._lock:
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            updated = [dict(c, generation_options=options) if c is chat else c for c in self.chats]
            if not core.save_chats(updated):
                return {"ok": False, "error": "Не удалось сохранить настройки чата."}
            chat["generation_options"] = options
        return {"ok": True}

    def set_chat_model(self, chat_id, model):
        """Remember which model this particular chat uses. Rolls back if the file cannot be written."""
        model = (model or "").strip()
        if not model:
            return {"ok": False, "error": "Не выбрана модель."}
        with self._lock:
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            had_model = "model" in chat
            old_model = chat.get("model")
            chat["model"] = model
            if not core.save_chats(self.chats):
                if had_model:
                    chat["model"] = old_model
                else:
                    chat.pop("model", None)
                return {"ok": False, "error": "Не удалось сохранить модель чата: история не записалась на диск."}
        return {"ok": True}

    def replace_chat_messages(self, chat_id, messages):
        """Save the chat with some messages removed. An empty list removes the chat itself."""
        if not isinstance(messages, list):
            return {"ok": False, "error": "Некорректные данные."}
        with self._lock:
            if self._chat_busy(chat_id):
                return {"ok": False, "error": "В этом чате идёт генерация. Дождитесь её завершения."}
            old_chats = list(self.chats)
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            old_messages = chat.get("messages")
            deleted = not messages
            if deleted:
                self.chats = [c for c in self.chats if c.get("id") != chat_id]
            else:
                chat["messages"] = list(messages)
            if not core.save_chats(self.chats):
                self.chats = old_chats
                chat["messages"] = old_messages
                return {"ok": False, "error": "Не удалось сохранить историю."}
        self._emit("history_changed", self.chats)
        return {"ok": True, "deleted": deleted}

    def delete_chat(self, chat_id):
        return self.delete_chats([chat_id])

    def delete_chats(self, chat_ids):
        """Remove only the IDs confirmed in the UI, in a single atomic write."""
        if not isinstance(chat_ids, list) or not chat_ids or any(
            not isinstance(chat_id, str) or not chat_id for chat_id in chat_ids
        ):
            return {"ok": False, "error": "Некорректный список чатов."}
        ids = set(chat_ids)
        with self._lock:
            remaining = [chat for chat in self.chats if chat["id"] not in ids]
            if len(remaining) == len(self.chats):
                return {"ok": True}
            if not core.save_chats(remaining):
                return {"ok": False, "error": "Не удалось сохранить историю."}
            self.chats = remaining
            # A failed write must also leave running generations intact.
            self._cancel_chat_tasks(ids)
        self._emit("history_changed", self.chats)
        return {"ok": True}

    def export_chat(self, chat_id):
        chat = next((c for c in self.chats if c.get("id") == chat_id), None)
        if not chat:
            return {"ok": False, "error": "Чат не найден."}
        return {"ok": True, "text": core.export_chat_text(chat), "filename": re.sub(r'[\\/:*?"<>|]+', "", chat.get("title", "chat"))[:40] or "chat"}
