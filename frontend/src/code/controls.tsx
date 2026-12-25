import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../Button";
import { readPref, t } from "./helpers";

const paths = {
  add: "M12 5v14M5 12h14",
  folder:
    "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18",
  file: "M6 3h8l5 5v13H6ZM14 3v6h5M9 13h7m-7 4h6",
  right: "m9 6 6 6-6 6",
  left: "m15 6-6 6 6 6",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M6 18 18 6",
  refresh: "M20 5v5h-5m5 0a8 8 0 1 0-1.6 7",
  trash: "M4 6h16M9 6V3h6v3m-9 0 1 14h10l1-14m-8 3v8m4-8v8",
  stop: "M6 6h12v12H6Z",
  copy: "M8 8h12v13H8ZM4 15V3h11",
  check: "m4 12 5 5L20 6",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18",
  lock: "M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 4v3",
};
type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="kc-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill={name === "stop" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Tool({
  icon,
  label,
  ...props
}: { icon: IconName; label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Button
      className="sb-toggle"
      aria-label={label}
      data-tip={label}
      data-tip-always
      {...props}
    >
      <Icon name={icon} />
    </Button>
  );
}
export function Copy({ text }: { text: string }) {
  const [status, setStatus] = useState<"ok" | "error" | null>(null);
  useEffect(() => {
    if (status) {
      const id = setTimeout(() => setStatus(null), 1800);
      return () => clearTimeout(id);
    }
  }, [status]);
  return (
    <Tool
      icon={status === "ok" ? "check" : "copy"}
      label={
        status === "error"
          ? t("Не удалось скопировать", "Copy failed")
          : t("Копировать", "Copy")
      }
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus("ok");
        } catch {
          setStatus("error");
        }
      }}
    />
  );
}

// Native modal focus containment also keeps WebView controls outside the
// workspace inactive. Explicit capture is used for desktop keyboard shortcuts.
export function Modal({
  title,
  children,
  dismiss,
}: {
  title: string;
  children: ReactNode;
  dismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLElement>("[data-first]")?.focus();
    return () => {
      dialog.close?.();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal kc-dialog"
      aria-label={title}
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          dismiss();
        }
      }}
    >
      <div className="kc-line">
        <h3>{title}</h3>
        <Tool icon="close" label={t("Закрыть", "Close")} onClick={dismiss} />
      </div>
      {children}
    </dialog>
  );
}

// Start each drag at the visible edge. Resizing the window must not
// overwrite the user's preferred size for a larger window.
export function usePanelSize(
  axis: "x" | "y",
  preference: string,
  fallback: number,
  min: number,
) {
  const ref = useRef<HTMLDivElement>(null);
  const [preferred, resize] = useState(() => readPref(preference, fallback));
  const [max, setMax] = useState(fallback);
  useLayoutEffect(() => {
    const area = ref.current!.parentElement!;
    const measure = () => {
      const available = axis === "x" ? area.clientWidth : area.clientHeight;
      if (!available) return;
      const limit = axis === "x" ? Math.min(640, available * 0.4) : available * 0.46;
      setMax(Math.max(min, Math.floor(limit)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [axis, min]);
  const initial = Math.min(max, Math.max(min, preferred));
  return {
    ref,
    size: initial,
    splitter: { axis, preference, min, max, initial, onChange: resize },
  };
}

export function Splitter({
  axis,
  label,
  initial,
  preference,
  min,
  max,
  onChange,
}: {
  axis: "x" | "y";
  label: string;
  initial: number;
  preference: string;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const start = useRef({ at: 0, size: initial });
  const update = (size: number) => {
    const value = Math.round(Math.max(min, Math.min(max, size)));
    onChange(value);
    try {
      localStorage.setItem("kernelai.code" + preference, String(value));
    } catch {}
  };
  return (
    <div
      role="separator"
      aria-label={label}
      tabIndex={0}
      aria-valuenow={initial}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      className={"kc-split kc-" + axis}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = {
          at: axis === "x" ? e.clientX : e.clientY,
          size: initial,
        };
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        update(
          start.current.size +
            start.current.at -
            (axis === "x" ? e.clientX : e.clientY),
        );
      }}
      onKeyDown={(e) => {
        if (e.key === (axis === "x" ? "ArrowLeft" : "ArrowUp"))
          update(initial + 16);
        else if (e.key === (axis === "x" ? "ArrowRight" : "ArrowDown"))
          update(initial - 16);
        else return;
        e.preventDefault();
      }}
    />
  );
}
