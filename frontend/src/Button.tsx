import type { ComponentProps, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

export function Button(props: ComponentProps<"button">) {
  return <button type="button" data-kernel-button="" {...props} />;
}

export function handleChoiceKeyDown(
  event: Pick<KeyboardEvent, "key" | "currentTarget" | "preventDefault">,
) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (!(event.currentTarget instanceof HTMLButtonElement)) return;
  event.preventDefault();
  event.currentTarget.click();
}

// Transient native popups use the same markup without mounting a root per item.
export function snapshot(content: ReactNode) {
  const container = document.createElement("div");
  const root = createRoot(container);
  flushSync(() => root.render(content));
  const copy = container.cloneNode(true) as HTMLDivElement;
  root.unmount();
  return copy;
}
let template: HTMLButtonElement;
export function makeButton() {
  template ??= snapshot(<Button />).firstElementChild as HTMLButtonElement;
  return template.cloneNode(true) as HTMLButtonElement;
}

// Color pickers and preset swatches display their own color samples.
export const buttonSelector =
  "[data-kernel-button]:not(.ap-color-trigger,.ap-preset)";

// These controls use their parent's surface until selected or interacted with.
// Class selectors also cover buttons created after bootstrap and preview copies.
export const plainButtonSelector = [
  ".window-control", ".task-details-toggle", ".history-link",
  ".sb-toggle", ".sidebar-chat", ".sidebar-more",
  ".settings-tab", ".ap-back", ".ap-profiles-link", ".ap-wall-tabs button",
  ".float-item", ".composer-model-trigger", ".composer .tool-button",
  ".message-actions button", ".attachment-type", ".attachment-open",
  ".attachment-chip.is-file .attachment-remove",
  ".num-step:not(.dev-delay-custom *)",
].join(",");
