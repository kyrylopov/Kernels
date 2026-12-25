export function required<T>(value: T | null | undefined, name = "element"): T {
  if (value == null) throw new Error("Missing " + name);
  return value;
}
export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message || String(e) : String(e);
}
export function $(
  id:
    | "chatContextMeter"
    | "taskDetailsToggle"
    | "taskCancel"
    | "windowMinimize"
    | "windowMaximize"
    | "windowClose"
    | "cancelMessageEdit"
    | "modelTrigger"
    | "sendButton"
    | "attachButton"
    | "micButton"
    | "installOllama"
    | "refreshModels"
    | "customPull"
    | "freeMemory"
    | "testVoice"
    | "checkUpdates"
    | "copyLog"
    | "openLog"
    | "devDelayPresets"
    | "devInstallStart"
    | "devInstallStop"
    | "showDevToast"
    | "copyDevDiagnostics"
    | "resetDevSettings"
    | "sidebarToggle"
    | "newChat"
    | "chatsButton",
): HTMLElementTagNameMap["button"];
export function $(
  id:
    | "fileInput"
    | "customModelName"
    | "settingShowThinking"
    | "settingMonitoring"
    | "settingConnText"
    | "settingTtsVolume"
    | "settingAutoUpdates"
    | "devModeEnabled"
    | "devMockMode"
    | "devMockModelPicker"
    | "devDelayInput"
    | "devMockFailure"
    | "devForceOffline"
    | "devInstallTitle"
    | "devInstallDuration"
    | "devInstallSuccessTitle"
    | "devInstallFailureTitle"
    | "devInstallIndeterminate"
    | "devToastText",
): HTMLElementTagNameMap["input"];
export function $(
  id: "promptInput" | "settingSystemPrompt" | "devResponseTemplate",
): HTMLElementTagNameMap["textarea"];
export function $(
  id:
    | "modelSelect"
    | "settingCreativity"
    | "settingContext"
    | "settingThinking"
    | "settingPredict"
    | "settingDictation"
    | "settingTheme"
    | "settingLanguage"
    | "settingConnPos"
    | "settingKeep"
    | "settingVoiceQuality"
    | "settingVoiceLang"
    | "settingTtsVoice"
    | "devResponseDelay"
    | "devInstallOutcome",
): HTMLElementTagNameMap["select"];
export function $(id: "ttsVolumeValue"): HTMLElementTagNameMap["output"];
export function $(id: string): HTMLElement;
export function $(id: string) {
  return required(document.getElementById(id), id);
}
