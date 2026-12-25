import type { CodeEvents } from "./codeApi";

type Bindings = { [K in keyof CodeEvents]: (data: CodeEvents[K]) => void };

// Subscribe once for the lifetime of the host, including periods when the
// workspace is hidden. Native callbacks can arrive before an RPC resolves.
export function listenToCode(bindings: Bindings) {
  const cleanups: (() => void)[] = [];
  function register<K extends keyof CodeEvents>(key: K) {
    const listener = (event: CustomEvent<CodeEvents[K]>) => {
      if (event.detail) bindings[key](event.detail);
    };
    window.addEventListener(key, listener as EventListener);
    cleanups.push(() =>
      window.removeEventListener(key, listener as EventListener),
    );
  }
  (Object.keys(bindings) as (keyof CodeEvents)[]).forEach(register);
  return () => cleanups.forEach((remove) => remove());
}
