import { lang, tr } from "./i18n";

/* Shared human-readable duration, e.g. "1 мин 5 сек" or "5.3 сек". */
export function formatDuration(seconds: number) {
  if (seconds < 60) {
    return `${seconds.toFixed(1)} ${tr("сек")}`;
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return secs > 0
    ? `${mins} ${tr("мин")} ${secs} ${tr("сек")}`
    : `${mins} ${tr("мин")}`;
}

/* Transfer speed in megabits per second, e.g. "12,4 Мбит/с". */
export function formatSpeed(bytesPerSecond: number) {
  const mbit = (bytesPerSecond * 8) / 1e6;
  const value = mbit.toLocaleString(lang === "en" ? "en-US" : "ru-RU", {
    maximumFractionDigits: mbit >= 100 ? 0 : 1,
  });
  return value + (lang === "en" ? " Mbps" : " Мбит/с");
}

/* Short remaining time, e.g. "~2 мин 10 сек". */
export function formatEta(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return "~" + total + " " + tr("сек");
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return (
    "~" + mins + " " + tr("мин") + (secs ? " " + secs + " " + tr("сек") : "")
  );
}
