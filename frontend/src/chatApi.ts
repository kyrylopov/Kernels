import type { CodeBridge } from "./code/codeApi";
import type { Model } from "./ModelGrid";
import type { Message } from "./ChatMessage";
export type Chat = {
  id: string;
  title: string;
  model: string;
  messages: Message[];
  updated?: number;
  generation_options?: ChatOptions;
};
export type ChatOptions = {
  creativity: "Точнее" | "Сбалансированно" | "Креативнее";
  num_ctx_label:
    | "Авто (по умолчанию)"
    | "8 192"
    | "16 384"
    | "32 768"
    | "65 536"
    | "131 072"
    | "262 144"
    | "524 288"
    | "1 048 576";
  context_mode?: "auto" | "manual" | "max";
};
export type Settings = Partial<
  ChatOptions & {
    theme: string;
    model: string;
    thinking_level: "low" | "medium" | "high" | "max";
    context_mode: "auto" | "manual" | "max";
    last_workspace: "kernel_ai" | "kernel_code";
    system_prompt: string;
    num_predict: number;
    show_thinking: boolean;
    dictation_max_seconds: number;
    language: string;
    voice_quality: string;
    voice_lang: string;
    tts_voice: string;
    tts_volume: number;
    keep_alive: string;
    monitoring: boolean;
    metrics: string[];
    sidebar_width: number;
    sidebar_collapsed: boolean;
    sidebar_labels: string[];
    check_updates: boolean;
    mic_consent: boolean;
  }
>;
export type DeveloperSettings = Partial<{
  dev_mode_enabled: boolean;
  mock_mode: boolean;
  mock_failure: boolean;
  mock_model_picker: boolean;
  force_offline: boolean;
  mock_delay_ms: number;
  mock_response: string;
  mock_install_duration_ms: number;
  mock_install_title: string;
  mock_install_outcome: "success" | "failure";
  mock_install_indeterminate: boolean;
  mock_install_success_title: string;
  mock_install_failure_title: string;
}>;
export type Attachment = {
  name: string;
  kind: "image" | "text" | "file_text";
  preview?: string | null;
  data?: string;
  text?: string;
};
export type SendRequest = {
  generation_options: ChatOptions;
  picker_model: string;
  model: string;
  content: string;
  attachments: Attachment[];
  history: Message[];
  replace_branch: boolean;
  regenerate_style?: string;
  regenerate_hint?: string;
  chat_id: string | null;
};
export type Result<T extends object = object> =
  ({ ok: true; error?: never } & T) | { ok: false; error?: string };
export function sendMessage(payload: SendRequest) {
  return api().send_message({
    ...payload,
    attachments: payload.attachments.map(({ name, kind, data, text }) => ({
      name,
      kind,
      data,
      text,
    })),
  });
}
export interface Bridge extends CodeBridge {
  send_message(
    payload: SendRequest,
  ): Promise<
    Result<{ task_id: string; chat_id: string; user_message: Message }>
  >;
  set_chat_options(id: string, options: ChatOptions): Promise<Result>;
  save_appearance(value: unknown): Promise<boolean>;
  store_wallpaper(uri: string): Promise<string>;
  load_wallpaper(key: string): Promise<string>;
  export_appearance(value: unknown): Promise<boolean>;
  update_developer_setting<K extends keyof DeveloperSettings>(
    key: K,
    value: DeveloperSettings[K],
  ): Promise<Result>;
  reset_developer_settings(): Promise<Result<{ settings: DeveloperSettings }>>;
  get_developer_diagnostics(): Promise<Record<string, unknown>>;
  minimize_window(): Promise<void>;
  toggle_maximize(): Promise<boolean | null>;
  close_window(): Promise<void>;
  start_resize?(edge: string): Promise<boolean>;
  on_window_closing(): Promise<boolean>;
  bootstrap(): Promise<{
    app: { name: string; version: string };
    settings: Settings;
    developer_settings: DeveloperSettings;
    chats: Chat[];
    models: Model[];
    appearance: unknown;
    model_catalog: { path: string; count: number; error: string | null };
    history_error: boolean;
    ollama: { installed: boolean; running: boolean };
    voice: { ready: boolean; quality: string; language: string };
    tts: { voices: string[]; voice: string };
    metrics: Record<string, string>;
    developer_build: boolean;
  }>;
  get_models(): Promise<Model[]>;
  refresh_models(): Promise<{
    ok: boolean;
    error: string | null;
    models: Model[];
  }>;
  get_voice_status(): Promise<{ ready: boolean }>;
  get_connection_status(): Promise<{ installed: boolean; running: boolean }>;
  get_chats(): Promise<Chat[]>;
  update_setting<K extends keyof Settings>(
    key: K,
    value: Settings[K],
  ): Promise<Result>;
  stop_generation(task_id: string): Promise<Result>;
  rename_chat(chat_id: string, title: string): Promise<Result>;
  set_chat_model(chat_id: string, model: string): Promise<Result>;
  replace_chat_messages(
    chat_id: string,
    messages: Message[],
  ): Promise<Result<{ deleted?: boolean }>>;
  delete_chat(chat_id: string): Promise<Result>;
  delete_chats(chat_ids: string[]): Promise<Result>;
  export_chat(
    chat_id: string,
  ): Promise<Result<{ text: string; filename: string }>>;
  pull_model(model_id: string): Promise<Result<{ task_id: string }>>;
  cancel_model_pull(model_id: string): Promise<Result>;
  delete_model(model_id: string): Promise<Result<{ models: Model[] }>>;
  get_metrics(): Promise<Record<string, string>>;
  free_memory(): Promise<Result<{ count: number }>>;
  prepare_voice(): Promise<Result>;
  transcribe_audio(wav_base64: string): Promise<Result<{ text: string }>>;
  prepare_tts(): Promise<Result>;
  speak(
    text: string,
  ): Promise<
    | { ok: true; audio: string }
    | { ok: false; need_install: "tts"; voice: string }
    | { ok: false; need_install?: never; error: string }
  >;
  check_updates(): Promise<Result<{ update: { version: string } | null }>>;
  get_log(): Promise<{ ok: true; text: string }>;
  open_log_folder(): Promise<Result>;
  install_ollama(): Promise<Result>;
  close(): Promise<boolean>;
}
declare global {
  interface Window {
    pywebview?: { api: Bridge };
    confirmWindowClose: () => Promise<boolean>;
  }
}
export type Bootstrap = Awaited<ReturnType<Bridge["bootstrap"]>>;
export function api(): Bridge {
  const bridge = window.pywebview?.api;
  if (!bridge) throw new Error("Python bridge unavailable");
  return bridge;
}
export interface ChatEvent {
  task_id: string;
  chat_id?: string;
  text?: string;
  stage?: string;
  answer?: string;
  error?: string;
  stopped?: boolean;
  chat_deleted?: boolean;
  save_error?: string | null;
  speed?: number | null;
  elapsed?: number;
  context_tokens?: number | null;
  context_limit?: number;
  context_exact?: boolean;
  truncated?: boolean;
  reset_answer?: boolean;
  history_trimmed?: boolean;
  branch_preserved?: boolean;
}

interface Progress {
  text: string;
  progress?: number | null;
  /* bytes per second and seconds remaining, when the backend measured them */
  speed?: number;
  eta?: number;
  /* downloaded / total bytes, when the backend knows the archive or model size */
  done?: number;
  total?: number;
}
declare global {
  interface WindowEventMap {
    window_maximized: CustomEvent<boolean>;
    chat_chunk: CustomEvent<ChatEvent & { text: string }>;
    chat_stage: CustomEvent<ChatEvent & { stage: string }>;
    chat_error: CustomEvent<ChatEvent & { error: string }>;
    chat_done: CustomEvent<ChatEvent & { answer: string }>;
    history_changed: CustomEvent<Chat[]>;
    model_progress: CustomEvent<
      Progress & { id: string; progress: number | null }
    >;
    model_operation_done: CustomEvent<{
      ok: boolean;
      id: string;
      models: Model[];
      cancelled?: boolean;
      error?: string;
    }>;
    voice_install_status: CustomEvent<Progress>;
    voice_install_done: CustomEvent<Result>;
    tts_install_status: CustomEvent<Progress>;
    tts_install_done: CustomEvent<Result>;
    setup_status: CustomEvent<Progress>;
    setup_progress: CustomEvent<{
      progress: number;
      speed?: number;
      eta?: number;
      done?: number;
      total?: number;
    }>;
    setup_done: CustomEvent<Result>;
  }
}
export function readOptions(
  creativity: string,
  num_ctx_label: string,
): ChatOptions {
  if (num_ctx_label === "max")
    return {
      ...readOptions(creativity, "Авто (по умолчанию)"),
      context_mode: "max",
    };
  if (
    (creativity === "Точнее" ||
      creativity === "Сбалансированно" ||
      creativity === "Креативнее") &&
    (num_ctx_label === "Авто (по умолчанию)" ||
      num_ctx_label === "8 192" ||
      num_ctx_label === "16 384" ||
      num_ctx_label === "32 768" ||
      num_ctx_label === "65 536" ||
      num_ctx_label === "131 072")
  )
    return { creativity, num_ctx_label };
  throw new Error("Некорректные настройки чата");
}
