import type { Dialogs, Dialog, DialogResult } from "./uiTypes";
import type { Settings } from "./chatApi";
import { errorMessage } from "./dom";
import { tr } from "./i18n";
import { resampleAudio, arrayBufferToBase64, encodeWav } from "./audio";
import { state } from "./chatStore";
import { api } from "./chatApi";
import { $ } from "./dom";
export function createVoice({
  autoGrow,
  draftKey,
  installVoiceFlow,
  installWhisperFlow,
  openModal,
  saveDraft,
  setSetting,
  toast,
  uiConfirm,
}: Dialogs & {
  autoGrow(): void;
  draftKey(id?: string | null): string;
  saveDraft(): void;
  installVoiceFlow: (voice: string, text: string) => Promise<void>;
  installWhisperFlow(): Promise<void>;
  openModal(opts: Dialog): Promise<DialogResult>;
  setSetting<K extends keyof Settings>(
    key: K,
    value: Settings[K],
  ): Promise<boolean>;
}) {
  const playingSpeech = new Set<HTMLAudioElement>();
  let speechRequestId = 0;
  let activeSpeech: { source: string | null; text: string } | null = null;
  function emitTtsState(loading = false) {
    window.dispatchEvent(
      new CustomEvent("tts-state", {
        detail: {
          source: activeSpeech?.source ?? null,
          loading,
          playing: playingSpeech.size > 0,
        },
      }),
    );
  }
  function stopSpeech() {
    speechRequestId += 1;
    for (const audio of playingSpeech) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (e) {}
    }
    playingSpeech.clear();
    if (activeSpeech) {
      activeSpeech = null;
      emitTtsState(false);
    }
  }
  function ttsVolumePercent() {
    const value = state.settings.tts_volume;
    return typeof value === "number" && Number.isFinite(value)
      ? Math.min(100, Math.max(0, value))
      : 100;
  }
  async function speakText(text: string, source?: string) {
    const key = source ?? null;
    if (
      activeSpeech &&
      (key !== null ? activeSpeech.source === key : activeSpeech.text === text)
    ) {
      stopSpeech();
      return;
    }
    stopSpeech();
    const requestId = speechRequestId;
    activeSpeech = { source: key, text };
    emitTtsState(true);
    toast(tr("Готовлю озвучивание…"));
    let r;
    try {
      r = await api().speak(text);
    } catch (e) {
      if (requestId !== speechRequestId) return;
      activeSpeech = null;
      emitTtsState(false);
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
      return;
    }
    if (requestId !== speechRequestId) return;
    if (!r.ok) {
      activeSpeech = null;
      emitTtsState(false);
      if (r.need_install) {
        await installVoiceFlow(r.voice, text);
        return;
      }
      toast(r.error);
      return;
    }
    const audio = new Audio("data:audio/wav;base64," + r.audio);
    audio.volume = ttsVolumePercent() / 100;
    playingSpeech.add(audio);
    const release = () => {
      playingSpeech.delete(audio);
      if (requestId === speechRequestId) {
        activeSpeech = null;
        emitTtsState(false);
      }
    };
    audio.addEventListener("ended", release, { once: true });
    audio.addEventListener("error", release, { once: true });
    emitTtsState(false);
    audio.play().catch(() => {
      release();
      if (requestId === speechRequestId) {
        toast(tr("Не удалось воспроизвести звук."));
      }
    });
  }
  const WHISPER_RATE = 16000;
  let codeOwner: string | null = null;
  function notifyCode(recording: boolean, transcribing: boolean) {
    if (codeOwner !== null)
      window.dispatchEvent(
        new CustomEvent("code-mic-state", {
          detail: { owner: codeOwner, recording, transcribing },
        }),
      );
  }
  /* safely frees everything a recording may hold; can be called at any stage, any number of times */
  async function releaseMic() {
    const processor = state.processor,
      source = state.voiceSource,
      stream = state.voiceStream,
      ctx = state.audioContext;
    state.processor = null;
    state.voiceSource = null;
    state.voiceStream = null;
    state.audioContext = null;
    if (processor) {
      processor.onaudioprocess = null;
      try {
        processor.disconnect();
      } catch (e) {}
    }
    if (source) {
      try {
        source.disconnect();
      } catch (e) {}
    }
    if (stream) {
      try {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch (e) {}
        });
      } catch (e) {}
    }
    if (ctx && ctx.state !== "closed") {
      try {
        await ctx.close();
      } catch (e) {}
    }
    $("micButton").classList.remove("recording");
  }
  async function startMic(owner: string | null = null) {
    if (state.micStarting || state.micStopping || state.transcribing) return;
    if (state.voiceStream) {
      if (codeOwner === owner) void stopMic();
      return;
    }
    if (!state.bootstrap?.voice.ready) {
      await installWhisperFlow();
      return;
    }
    if (!state.settings.mic_consent) {
      const ok = await uiConfirm({
        title: tr("Разрешить доступ к микрофону?"),
        message: tr(
          "Kernel AI использует микрофон только пока вы записываете голос. Запись обрабатывается на вашем компьютере и никуда не отправляется.",
        ),
        confirmText: tr("Разрешить"),
        cancelText: tr("Не разрешать"),
      });
      if (!ok) return;
      /* awaited: the Python side checks this flag when WebView2 asks for the microphone */
      if (!(await setSetting("mic_consent", true))) return;
    }
    state.voiceOwner = state.chatId;
    codeOwner = owner;
    state.micStarting = true;
    try {
      state.voiceStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1 },
      });
      const AC = window.AudioContext || window.webkitAudioContext;
      try {
        state.audioContext = new AC({ sampleRate: WHISPER_RATE });
      } catch (e) {
        state.audioContext = new AC();
      }
      const ctx = state.audioContext;
      if (ctx.state === "suspended") await ctx.resume();
      /* the real rate of the audio device can differ from the requested one; it is resampled before the WAV is written */
      state.voiceRate = ctx.sampleRate || WHISPER_RATE;
      state.voiceChunks = [];
      state.voiceSamples = 0;
      state.voiceLimitHit = false;
      const source = ctx.createMediaStreamSource(state.voiceStream);
      state.voiceSource = source;
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const seconds = state.settings.dictation_max_seconds || 120;
      const limit = state.voiceRate * seconds;
      processor.onaudioprocess = (e) => {
        if (state.processor !== processor || state.voiceSamples >= limit)
          return;
        const data = e.inputBuffer.getChannelData(0);
        state.voiceChunks.push(new Float32Array(data));
        state.voiceSamples += data.length;
        if (state.voiceSamples >= limit && !state.voiceLimitHit) {
          state.voiceLimitHit = true;
          window.setTimeout(() => {
            toast(
              tr("Достигнут предел записи — {n} с. Распознаю записанное.", {
                n: seconds,
              }),
            );
            stopMic();
          }, 0);
        }
      };
      state.processor = processor;
      source.connect(processor);
      processor.connect(ctx.destination);
      notifyCode(true, false);
      $("micButton").classList.add("recording");
      $("voiceNote").textContent = tr(
        "Идёт запись… нажмите микрофон, чтобы закончить.",
      );
    } catch (e) {
      notifyCode(false, false);
      codeOwner = null;
      /* the stream may already be open: switch the microphone off whatever failed */
      await releaseMic();
      state.voiceChunks = [];
      state.voiceSamples = 0;
      if (
        e instanceof Error &&
        (e.name === "NotAllowedError" ||
          e.name === "SecurityError" ||
          e.name === "PermissionDeniedError")
      ) {
        setSetting("mic_consent", false);
        await openModal({
          title: tr("Нет доступа к микрофону"),
          message: tr(
            "Система запретила доступ к микрофону. Откройте Параметры Windows → Конфиденциальность → Микрофон, разрешите доступ приложениям и попробуйте снова.",
          ),
          confirmText: tr("Понятно"),
          hideCancel: true,
        });
      } else
        toast(
          tr("Не удалось включить микрофон: {e}", {
            e: errorMessage(e),
          }),
        );
    } finally {
      state.micStarting = false;
    }
  }
  async function stopMic() {
    if (!state.voiceStream || state.micStopping) return;
    state.micStopping = true;
    const owner =
      state.voiceOwner === undefined ? state.chatId : state.voiceOwner;
    const chunks = state.voiceChunks,
      rate = state.voiceRate || WHISPER_RATE;
    state.voiceChunks = [];
    state.voiceSamples = 0;
    state.voiceLimitHit = false;
    try {
      await releaseMic();
      const length = chunks.reduce((a, c) => a + c.length, 0);
      if (!length) {
        toast(tr("Запись пустая."));
        return;
      }
      state.transcribing = true;
      notifyCode(false, true);
      $("voiceNote").textContent = tr("Распознаю речь локально…");
      let samples: Float32Array = new Float32Array(length);
      let off = 0;
      chunks.forEach((c) => {
        samples.set(c, off);
        off += c.length;
      });
      samples = resampleAudio(samples, rate, WHISPER_RATE);
      const r = await api().transcribe_audio(
        arrayBufferToBase64(encodeWav(samples, WHISPER_RATE)),
      );
      if (r && r.ok && codeOwner !== null) {
        window.dispatchEvent(
          new CustomEvent("code-transcript", {
            detail: { owner: codeOwner, text: r.text },
          }),
        );
      } else if (r && r.ok && owner !== state.chatId) {
        if (!owner || state.chats.some((c) => c.id === owner)) {
          const key = draftKey(owner);
          localStorage.setItem(
            key,
            [(localStorage.getItem(key) || "").trim(), r.text]
              .filter(Boolean)
              .join(" "),
          );
        }
      } else if (r && r.ok) {
        $("promptInput").value = [$("promptInput").value.trim(), r.text]
          .filter(Boolean)
          .join(" ");
        autoGrow();
        saveDraft();
        $("promptInput").focus();
      } else toast((r && r.error) || tr("Не удалось распознать речь."));
    } catch (e) {
      toast(
        tr("Не удалось распознать речь: {e}", {
          e: errorMessage(e),
        }),
      );
    } finally {
      await releaseMic();
      notifyCode(false, false);
      codeOwner = null;
      state.transcribing = false;
      state.micStopping = false;
      $("voiceNote").textContent = "";
    }
  }

  return { playingSpeech, speakText, stopSpeech, startMic, ttsVolumePercent };
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}
