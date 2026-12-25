import { lang, tr } from "../i18n";
import { formatDuration } from "../duration";
import type { CodeModel, Reply } from "./codeApi";

export const t = (ru: string, en: string) => (lang === "en" ? en : tr(ru));
export const modelKey = (id: string) =>
  id
    .trim()
    .toLowerCase()
    .replace(/:latest$/, "");
export const modelId = (model: CodeModel) => model.installed_id || model.id;
export function installed(models: CodeModel[]) {
  const unique = new Map<string, CodeModel>();
  for (const model of models) {
    if (model.installed) unique.set(modelKey(modelId(model)), model);
  }
  return [...unique.values()];
}
export function checked<T extends object>(result: Reply<T>) {
  if (!result.ok)
    throw new Error(
      result.error || t("Операция отменена", "Operation cancelled"),
    );
  return result;
}
export function readPref(name: string, fallback: number) {
  try {
    const saved = localStorage.getItem("kernelai.code" + name);
    if (saved !== null && Number.isFinite(+saved)) return +saved;
  } catch {
    /* Local preferences are optional. */
  }
  return fallback;
}
export function savePref(name: string, value: number) {
  try {
    localStorage.setItem("kernelai.code" + name, String(value));
  } catch {}
}
export const size = (n: number) =>
  n >= 1048576
    ? (n / 1048576).toFixed(1) + t(" МБ", " MB")
    : n >= 1024
      ? Math.ceil(n / 1024) + t(" КБ", " KB")
      : n + t(" Б", " B");
export const duration = (s: number) => formatDuration(s);
