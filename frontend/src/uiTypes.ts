export type Dialog = {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  skipText?: string;
  danger?: boolean;
  hideCancel?: boolean;
  input?: { value?: string; placeholder?: string; maxLength?: number } | null;
};
export type DialogResult = boolean | string | null;
export type Dialogs = {
  toast: (message: string) => void;
  uiConfirm: (options: Dialog) => Promise<DialogResult>;
};
export type Floating = {
  menu: HTMLElement;
  anchor: HTMLElement;
  parent: Floating | null;
  onClose?(): void;
};
export type MenuOptions = {
  parent?: Floating | null;
  rect?: DOMRect | null;
  matchWidth?: boolean;
  side?: string;
  align?: string;
  onClose?(): void;
};
export type SelectOptions = {
  model?: boolean;
  wrapClass?: string;
  btnClass?: string;
  menuClass?: string;
  align?: string;
  pulse?: boolean;
  /* Extra action pinned under the choice list (e.g. "＋ Добавить модель"). */
  footer?: { label: string; action: () => void };
};
export type TipOptions = { pos?: string; sub?: string };
