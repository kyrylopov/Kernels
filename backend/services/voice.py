import base64
import io
import os
import threading
import uuid
import wave
from backend import core


class Voice:
    def _voice_ready(self):
        quality = self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY)
        size, _ = core.WHISPER_QUALITY.get(quality, core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY])
        return bool(core.find_whisper_exe()) and core.whisper_model_ready(size)

    def prepare_voice(self):
        with self._lock:
            if self._voice_installing:
                return {"ok": True, "already_running": True}
            self._voice_installing = True
        task_id = uuid.uuid4().hex
        try:
            threading.Thread(target=self._prepare_voice_worker, args=(task_id,), daemon=True).start()
        except Exception:
            with self._lock:
                self._voice_installing = False
            raise
        return {"ok": True, "task_id": task_id}

    def _prepare_voice_worker(self, task_id):
        try:
            quality = self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY)
            size, _ = core.WHISPER_QUALITY.get(quality, core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY])
            def progress(label):
                meter = core.SpeedMeter()
                def callback(done, total):
                    if not total:
                        return
                    event = {"text": f"{label}: {int(done * 100 / total)}%"}
                    speed = meter.update(done)
                    if speed:
                        event["speed"] = speed
                        event["eta"] = max(0, (total - done) / speed)
                    self._emit("voice_install_status", event)
                return callback
            if not core.vc_redist_installed_hint():
                try:
                    core.ensure_vc_redist(
                        progress("Скачиваю Visual C++"),
                        status=lambda msg: self._emit("voice_install_status", {"text": msg})
                    )
                except Exception as exc:
                    core.log_error("Visual C++ для Whisper", exc)
            if not core.find_whisper_exe():
                self._emit("voice_install_status", {"text": "Скачиваю движок Whisper…"})
                core.install_whisper_engine(progress("Скачиваю движок Whisper"))
            if not core.whisper_model_ready(size):
                self._emit("voice_install_status", {"text": "Скачиваю модель распознавания речи…"})
                core.ensure_whisper_model(size, progress("Скачиваю модель Whisper"))
            self._emit("voice_install_done", {"ok": True})
        except Exception as exc:
            core.log_error("установка голосового ввода", exc)
            self._emit("voice_install_done", {"ok": False, "error": str(exc)})
        finally:
            with self._lock:
                self._voice_installing = False

    MAX_WAV_BYTES = max(core.DICTATION_LIMITS) * 32000 + 65536

    def _validate_wav(self, raw):
        """Check that the data is a mono PCM WAV of a sane length before it is handed to Whisper."""
        if len(raw) > self.MAX_WAV_BYTES:
            raise ValueError("Запись слишком большая.")
        try:
            with wave.open(io.BytesIO(raw), "rb") as wav:
                rate = wav.getframerate()
                frames = wav.getnframes()
                if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or rate != 16000:
                    raise ValueError("Ожидается моно-запись 16 бит.")
                if frames / rate > core.normalize_dictation_limit(self.settings.get("dictation_max_seconds", 120)) + 1:
                    raise ValueError("Запись слишком длинная.")
        except wave.Error as exc:
            raise ValueError(f"Некорректный звуковой файл: {exc}")

    def transcribe_audio(self, wav_base64):
        path = None
        try:
            size, _ = core.WHISPER_QUALITY.get(
                self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY),
                core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY]
            )
            lang = core.WHISPER_LANG.get(self.settings.get("voice_lang", "Русский"), "ru")
            if not isinstance(wav_base64, str) or len(wav_base64) > self.MAX_WAV_BYTES * 4 // 3 + 16:
                raise ValueError("Запись слишком большая.")
            raw = base64.b64decode(wav_base64, validate=True)
            self._validate_wav(raw)
            folder = core.whisper_dir()
            # a unique name per call: parallel recognitions can never overwrite each other's audio
            path = os.path.join(folder, f"browser_recording_{uuid.uuid4().hex}.wav")
            with open(path, "wb") as file:
                file.write(raw)
            text = core.transcribe_wav(path, size, lang)
            return {"ok": True, "text": text}
        except Exception as exc:
            core.log_error("голосовой ввод", exc)
            return {"ok": False, "error": str(exc)}
        finally:
            if path:
                for leftover in (path, path[:-4] + ".txt"):
                    try:
                        if os.path.exists(leftover):
                            os.remove(leftover)
                    except OSError:
                        pass

    def prepare_tts(self):
        with self._lock:
            if self._tts_installing:
                return {"ok": True, "already_running": True}
            self._tts_installing = True
        try:
            threading.Thread(target=self._prepare_tts_worker, daemon=True).start()
        except Exception:
            with self._lock:
                self._tts_installing = False
            raise
        return {"ok": True}

    def _prepare_tts_worker(self):
        try:
            voice_label = self.settings.get("tts_voice", core.TTS_DEFAULT_VOICE)
            voice = core.TTS_VOICES.get(voice_label, "denis")

            def factory(label):
                meter = core.SpeedMeter()
                def callback(done, total):
                    event = {"text": str(label), "progress": (done / total) if total else None}
                    speed = meter.update(done)
                    if speed and total:
                        event["speed"] = speed
                        event["eta"] = max(0, (total - done) / speed)
                    self._emit("tts_install_status", event)
                return callback

            core.install_tts(voice, factory)
            self._emit("tts_install_done", {"ok": True})
        except Exception as exc:
            core.log_error("установка голоса", exc)
            self._emit("tts_install_done", {"ok": False, "error": str(exc)})
        finally:
            with self._lock:
                self._tts_installing = False

    def speak(self, text):
        try:
            if not isinstance(text, str) or len(text) > self.MAX_GENERATED_CHARS:
                return {"ok": False, "error": "Текст для озвучивания слишком длинный."}
            voice_label = self.settings.get("tts_voice", core.TTS_DEFAULT_VOICE)
            voice = core.TTS_VOICES.get(voice_label, "denis")
            clean = core.tts_clean_text(text or "")
            if not clean:
                return {"ok": False, "error": "В этом сообщении нечего озвучивать."}
            if not core.tts_ready(voice):
                # Nothing is downloaded silently: the interface asks the user first and then calls prepare_tts().
                return {"ok": False, "need_install": "tts", "voice": voice_label}
            path = os.path.join(core.tts_dir(), f"speech_{uuid.uuid4().hex}.wav")
            try:
                core.synth_piper(clean, voice, path)
                with open(path, "rb") as file:
                    audio = base64.b64encode(file.read()).decode("ascii")
            finally:
                try:
                    os.remove(path)
                except OSError:
                    pass
            return {"ok": True, "audio": audio}
        except Exception as exc:
            core.log_error("озвучивание", exc)
            return {"ok": False, "error": str(exc)}
