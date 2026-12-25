import type { ThemeValues, Spec } from "./theme";
import type { Dialog, Dialogs } from "./uiTypes";
import type { Message } from "./ChatMessage";
import { required, errorMessage } from "./dom";
type Theme = { base: string; image: string | null; values: ThemeValues };
type Profile = { id: string; name: string; theme: Theme };
type Rule = (selector: string, decl: string) => void;
type Studio = {
  body: HTMLElement;
  live: HTMLStyleElement;
  stylesReady: Promise<unknown>;
};
function lookup(values: Record<string, string>, key: string) {
  return values[key];
}
import {
  codePanels,
  registerButtonTargets,
  cssProps,
  labels,
  localLabels,
  localTypes,
  names,
  parts,
  presets,
  properties,
  regions,
  schema,
  sectionParts,
  targets,
} from "./theme";
import { makeButton, buttonSelector, plainButtonSelector } from "./Button";
import { api } from "./chatApi";
import { preview } from "./Preview";
/* The same editor and portable theme format are used by both application builds. */
export function createAppearance({
  toast,
  uiConfirm,
  uiPrompt,
  createMessage,
  applyTheme,
  enhanceSelect,
  visitPage,
}: Dialogs & {
  visitPage(change: () => void): void;
  uiPrompt(opts: Dialog & { value?: string }): Promise<string | null>;
  createMessage(
    role: Message["role"],
    content: string,
    data?: Partial<Message>,
  ): { wrap: Element };
  applyTheme(theme: string): void;
  enhanceSelect(node: HTMLSelectElement): void;
}) {
  registerButtonTargets();
  const panel = required(document.getElementById("settings-appearance"));
  const main = required(document.querySelector<HTMLElement>(".main"));
  const layer = document.createElement("div");
  layer.className = "appearance-backdrop";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML =
    '<div class="appearance-photo"></div><div class="appearance-tint"></div><div class="appearance-glow"></div>';
  main.prepend(layer);
  const [photo, tint, glow] = Array.from(layer.children) as HTMLElement[];
  const wallpaper = document.createElement("div");
  wallpaper.className = "ap-wallpaper";
  wallpaper.setAttribute("aria-hidden", "true");
  wallpaper.append(photo, tint);
  const sheet = document.createElement("style");
  document.head.append(sheet);
  const l = (pair: string) =>
    pair.split("|")[document.documentElement.lang === "en" ? 1 : 0] ||
    pair.split("|")[0];
  const dict = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const own = (obj: object, key: string) => Object.hasOwn(obj, key);
  const fresh = (base = "dark"): Theme => ({
    base,
    values: {},
    image: null,
  });
  const copy = <T>(value: T): T => structuredClone(value);
  let studioObserver: ResizeObserver | null = null,
    studio: Studio | null = null,
    chatStage = "welcome";
  const selections: Record<string, string> = {};
  function regionRules(v: ThemeValues, rule: Rule) {
    for (const [id, [, scope, surfaces]] of Object.entries(regions)) {
      const root = ":where(" + scope + ",[data-region=" + id + "])";
      for (const [p, vars] of Object.entries({
        text: ["text", "appearance-text"],
        muted: ["muted", "muted2", "appearance-muted", "st-sub"],
        accent: ["accent", "accent2", "appearance-accent"],
        line: ["line", "appearance-line", "st-line", "menu-line"],
      })) {
        const color = v["local.region" + id + "." + p];
        if (!color) continue;
        for (const name of vars) rule(root, "--" + name + ":" + color);
        if (p === "text") rule(root, "color:" + color);
      }
      const base = v["local.region" + id + ".text"];
      if (base) {
        const labels: Record<string, string> = {
          sidebar:
            ".brand b,.new-chat,.sidebar-chat-title,.metric-card b,.nav-item",
          top: ".windowbar-title,.crumb>span:first-child,.model-btn",
          chat: ".welcome h1,.message-content,.composer textarea",
          settings: "h2,h3,h4,.settings-tab,.set-button",
        };
        rule(root + " :where(" + labels[id] + ")", "color:" + base);
      }
      const surface = v["local.region" + id + ".surface"];
      if (surface)
        rule(root + " :where(" + surfaces + ")", "background-color:" + surface);
    }
  }
  function localRules(v: ThemeValues, rule: Rule) {
    if (own(draft.values, "accent") && v.frost !== "on") {
      rule(
        ":where(.new-chat,.composer .send-button:not(.stop),.set-button.primary,.seg-thumb)",
        "background:" + v.accent,
      );
    }
    for (const [id, part] of Object.entries(parts))
      for (const prop of part.keys) {
        if (id.startsWith("region") || id === "mic") continue;
        const x = v["local." + id + "." + prop];
        if (x === undefined) continue;
        let selector = ":is(" + (part.overrides[prop] || part.selector) + ")";
        if (prop === "hover" || prop === "hoverIcon")
          selector += ":is(:hover,[data-demo-hover])";
        if (prop === "active") selector += ":is(.active,.selected)";
        if (prop === "focus") selector += ":focus-within";
        const property =
          id === "model" && ["bg", "hover"].includes(prop)
            ? "background-color"
            : cssProps[prop];
        rule(
          selector,
          property +
            ":" +
            (prop === "glass"
              ? "blur(" + x + "px)"
              : prop === "radius"
                ? x + "px"
                : x),
        );
        if (prop === "connected" || prop === "disconnected")
          rule(
            selector,
            "box-shadow:0 0 8px color-mix(in srgb," + x + " 45%,transparent)",
          );
        if (prop === "active" && typeof x === "string" && x.endsWith("00"))
          rule(selector, "font-weight:700");
        if (id === "send" && (prop === "bg" || prop === "hover")) {
          const hoverColor = v["local.send.hover"] || x;
          rule(
            ":is(.composer .send-button:not(.stop)):is(:hover,[data-demo-hover])",
            "box-shadow:0 0 0 1px color-mix(in srgb," +
              hoverColor +
              " 45%,transparent)",
          );
        }
        if (id === "side" && prop === "bg")
          rule(selector, "--sidebar-surface:" + x);
        if (
          prop === "icon" ||
          prop === "hoverIcon" ||
          (prop === "text" &&
            [
              "newChat",
              "buttons",
              "actions",
              "menus",
              "tabs",
              "bottom",
            ].includes(id))
        )
          rule(selector + " svg", "color:" + x);
      }
  }

  Object.assign(labels, {
    accent: "Акцентный цвет|Accent color",
    text: "Цвет основного текста|Primary text",
    muted: "Цвет подписей и описаний|Secondary text",
    line: "Цвет рамок и разделителей|Borders and dividers",
    radius: "Скругление углов|Corner radius",
    bg: "Цвет основного фона|Canvas color",
    x: "По горизонтали|Horizontal",
    y: "По вертикали|Vertical",
    glowX: "По горизонтали|Horizontal",
    glowY: "По вертикали|Vertical",
  });
  function spec(key: string): Spec | null {
    if (own(schema, key)) return schema[key];
    if (
      (key.startsWith("mask.local.") || key.startsWith("mask.part.")) &&
      spec(key.slice(5))
    )
      return { type: "choice", initial: "off" };
    const [scope, id, prop, ...rest] = key.split(".");
    // Keep saved themes with retired welcome controls readable.
    if (key === "local.welcome.muted") return schema.muted;
    if (
      scope === "local" &&
      id === "quick" &&
      !rest.length &&
      ["bg", "hover", "text", "icon", "line"].includes(prop)
    )
      return schema[localTypes[prop] || prop];
    if (
      scope === "local" &&
      !rest.length &&
      own(parts, id) &&
      parts[id].keys.includes(prop)
    )
      return schema[localTypes[prop] || prop];
    if (
      scope === "part" &&
      !rest.length &&
      (own(targets, id) || /^id-[\w-]+$/.test(id)) &&
      properties.includes(prop)
    )
      return schema[prop];
    if (
      scope === "tone" &&
      !prop &&
      /^(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/.test(id)
    )
      return { type: "color", initial: ["#" + id, "#" + id] };
    return null;
  }
  function canonical(value: unknown) {
    const s = String(value).trim();
    if (
      !/^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|rgba?\([\d.\s,%/+-]+\))$/i.test(
        s,
      ) ||
      !CSS.supports("color", s)
    )
      throw Error(l("Некорректный цвет|Invalid color"));
    if (s.startsWith("#")) {
      let h = s.slice(1).toLowerCase();
      if (h.length <= 4) h = [...h].map((c) => c + c).join("");
      return "#" + h.padEnd(8, "f");
    }
    const el = document.createElement("span");
    el.style.color = s;
    document.body.append(el);
    const rgba = required(getComputedStyle(el).color.match(/[\d.]+/g)).map(
      Number,
    );
    el.remove();
    return (
      "#" +
      [...rgba.slice(0, 3), Math.round((rgba[3] ?? 1) * 255)]
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("")
    );
  }
  function computedHex(color: string) {
    if (!color || color === "transparent") return "#00000000";
    if (color.startsWith("#") || color.startsWith("rgb"))
      return canonical(color);
    const ctx = required(document.createElement("canvas").getContext("2d"));
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    return (
      "#" +
      Array.from(ctx.getImageData(0, 0, 1, 1).data, (x) =>
        x.toString(16).padStart(2, "0"),
      ).join("")
    );
  }
  function isBackdropBlur(s: Spec) {
    return s === schema.frostBlur || s === schema.glass;
  }
  function validate(theme: unknown) {
    if (
      !dict(theme) ||
      typeof theme.base !== "string" ||
      !own(presets, theme.base) ||
      !dict(theme.values)
    )
      throw Error(l("Некорректная тема|Invalid theme"));
    const out = fresh(theme.base);
    if (theme.image != null) {
      if (
        typeof theme.image !== "string" ||
        !/^[a-f0-9]{64}\.(png|jpeg|webp)$/.test(theme.image)
      )
        throw Error("Invalid wallpaper ID");
      out.image = theme.image;
    }
    const values = { ...theme.values };
    // Older profiles covered both columns with "shell". Keep that coverage.
    if (values.area === "shell") values.area = "window";
    // Expand legacy shared sliders once, before validating every new value.
    for (const [oldKey, first, second] of [
      ["controlAlpha", "buttonAlpha", "fieldAlpha"],
      ["borderAlpha", "panelBorderAlpha", "buttonBorderAlpha"],
    ]) {
      if (!own(values, oldKey)) continue;
      if (!own(values, first)) values[first] = values[oldKey];
      if (!own(values, second)) values[second] = values[oldKey];
      delete values[oldKey];
    }
    for (const [key, v] of Object.entries(values)) {
      const s = spec(key);
      if (!s) throw Error("Unknown parameter: " + key);
      if (s.type === "color") out.values[key] = canonical(v);
      else if (
        s.type === "choice" &&
        typeof v === "string" &&
        (key === "area"
          ? ["main", "window"]
          : key === "fit"
            ? ["cover", "contain", "fill", "none"]
            : ["on", "off"]
        ).includes(v)
      )
        out.values[key] = v;
      else if (
        s.type === "range" &&
        typeof v === "number" &&
        (isBackdropBlur(s) ? Number.isFinite(v) : Number.isInteger(v)) &&
        v >= required(s.min) &&
        v <= required(s.max)
      )
        out.values[key] = v;
      else
        throw Error(
          l("Недопустимое значение|Invalid value") + " (" + key + ")",
        );
    }
    // Migrate title-bar overrides only when the unified header has no explicit value.
    for (const key of Object.keys(out.values)) {
      const next = key
        .replace(/^(mask\.)?local\.mic\./, "$1local.attach.")
        .replace(/^local\.titleBar\./, "local.top.")
        .replace(/^part\.windowbar\./, "part.topbar.");
      if (next !== key) {
        if (!own(out.values, next)) out.values[next] = out.values[key];
        delete out.values[key];
      }
    }
    return out;
  }
  let draft = fresh(),
    profiles: Profile[] = [],
    selected: string | null = null,
    ready = false,
    mounted = false,
    lastBase = "",
    seenImage: string | null | undefined,
    undo: Theme[] = [],
    redo: Theme[] = [];
  let queue: Promise<boolean> = Promise.resolve(true),
    revision = 0,
    frame = 0,
    pendingEdit: { key: string; before: Theme } | null = null;
  const effective = () => ({ ...presets[draft.base], ...draft.values });
  function hoverTargets(root: HTMLElement, selector: string) {
    // Selected rows often keep their active paint even while hovered.
    return [...root.querySelectorAll<HTMLElement>(selector)].filter(
      (node) => !node.matches(".active,.selected,:disabled,[hidden]") &&
        getComputedStyle(node).display !== "none",
    );
  }
  function value(key: string): string | number {
    const all = effective(),
      s = required(spec(key), key);
    if (own(all, key) && !(all.frost === "on" && all["mask." + key] === "on"))
      return all[key];
    if (key === "wallImage") return draft.image ? "on" : "off";
    if (key.startsWith("local.")) {
      const [, id, p] = key.split("."),
        part = parts[id],
        selector = part.overrides[p] || part.selector;
      if (id.startsWith("region")) return value(p === "surface" ? "card" : p);
      const sample = studio?.body;
      const node =
        (sample && (p === "hover" || p === "hoverIcon")
          ? hoverTargets(sample, selector)[0]
          : sample?.querySelector(selector)) ||
        document.querySelector<HTMLElement>(selector);
      if (node && ["hover", "hoverIcon", "active"].includes(p)) {
        const marker = p === "active" ? "active" : null,
          was = marker
            ? node.classList.contains(marker)
            : node.hasAttribute("data-demo-hover");
        if (marker) node.classList.add(marker);
        else node.setAttribute("data-demo-hover", "");
        const style = getComputedStyle(node),
          c = p === "hoverIcon" ? style.color : style.backgroundColor;
        if (!was) {
          if (marker) node.classList.remove(marker);
          else node.removeAttribute("data-demo-hover");
        }
        return computedHex(c);
      }
      if (p === "disconnected" && !node) return "#e2aa5e";
      if (node) {
        const css = getComputedStyle(node);
        if (
          (p === "bg" || p === "indicator") &&
          css.backgroundImage.includes("gradient(")
        ) {
          const stop = css.backgroundImage.match(/rgba?\([^)]+\)/);
          if (stop) return canonical(stop[0]);
        }
        if (p === "radius")
          return Math.round(parseFloat(css.borderTopLeftRadius) || 0);
        if (p === "glass")
          return (
            parseFloat(css.backdropFilter.match(/[\d.]+/)?.[0] ?? "0") || 0
          );
        if (
          p === "line" &&
          ![
            css.borderTopWidth,
            css.borderRightWidth,
            css.borderBottomWidth,
            css.borderLeftWidth,
          ].some((x) => parseFloat(x))
        )
          return "#00000000";
        if (!["hover", "hoverIcon", "active", "focus"].includes(p)) {
          const edge = ["Top", "Right", "Bottom", "Left"].find((side) =>
            parseFloat(
              css.getPropertyValue("border-" + side.toLowerCase() + "-width"),
            ),
          );
          const color =
            cssProps[p] === "background"
              ? css.backgroundColor
              : p === "line"
                ? css.getPropertyValue(
                    "border-" + (edge || "Top").toLowerCase() + "-color",
                  )
                : css.color;
          return computedHex(color);
        }
      }
      return value(localTypes[p] || p);
    }
    if (key.startsWith("part.")) {
      const [, id, p] = key.split(".");
      const sample = own(targets, id)
        ? document.querySelector<HTMLElement>(targets[id][1])
        : null;
      if (sample) {
        for (const parent of Object.keys(targets)
          .slice(0, Object.keys(targets).indexOf(id))
          .reverse()) {
          const inherited = "part." + parent + "." + p;
          if (own(all, inherited) && sample.matches(targets[parent][1]))
            return all[inherited];
        }
      }
      if (p === "button")
        return value(
          lookup(
            {
              cards: "card",
              models: "card",
              settings: "card",
              history: "card",
              task: "card",
              panels: "panel",
              sidebar: "panel",
              topbar: "panel",
              windowbar: "panel",
              fields: "input",
              composer: "input",
              menus: "menu",
              modal: "menu",
              tip: "tip",
              toast: "menu",
            },
            id,
          ) || "button",
        );
      return value(p);
    }
    const token = lookup(
      {
        text: "text",
        muted: "muted",
        accent: "accent",
        line: "line",
        bg: "bg",
        card: "st-card",
        panel: "panel",
        input: "st-inset",
      },
      key,
    );
    if (token) {
      const paint = getComputedStyle(document.body)
        .getPropertyValue("--" + token)
        .trim();
      if (paint && CSS.supports("color", paint)) return computedHex(paint);
    }
    return Array.isArray(s.initial)
      ? s.initial[Number(draft.base === "light")]
      : s.initial;
  }
  function inform(err: unknown) {
    toast(errorMessage(err));
  }
  let backupOriginal = false;
  function persist(candidate: Profile | null = null, create = false) {
    const seq = ++revision;
    const owner = draft;
    const task = queue.then(async () => {
      if (!candidate && seq !== revision) return true;
      const library = create && candidate
        ? [...profiles, candidate]
        : profiles.map((p) => p.id === candidate?.id ? candidate : p);
      if (
        !(await api().save_appearance({
          version: 1,
          draft,
          profiles: library,
          selected: create && candidate && draft === owner ? candidate.id : selected,
          backup_original: backupOriginal,
        }))
      )
        throw Error(
          l("Не удалось сохранить оформление|Could not save appearance"),
        );
      backupOriginal = false;
      if (create && candidate) {
        profiles.push(candidate);
        if (draft === owner) selected = candidate.id;
      } else if (candidate) {
        const entry = profiles.find((p) => p.id === candidate.id);
        if (entry) entry.theme = candidate.theme;
      }
      return true;
    });
    queue = task.catch((e) => {
      inform(e);
      return false;
    });
    return queue;
  }
  const same = (a: Theme, b: Theme) =>
    a.base === b.base &&
    a.image === b.image &&
    Object.keys(a.values).length === Object.keys(b.values).length &&
    Object.keys(a.values).every((key) => a.values[key] === b.values[key]);
  function saved() {
    return profiles.find((p) => p.id === selected)?.theme || fresh(draft.base);
  }
  function hasUnsavedChanges() {
    return ready && !same(draft, saved());
  }
  function remember(previous = copy(draft)) {
    undo.push(previous);
    if (undo.length > 60) undo.shift();
    redo = [];
  }
  function change(key: string, v: string | number | undefined, live = false) {
    if (pendingEdit?.key !== key) pendingEdit = { key, before: copy(draft) };
    delete draft.values["mask." + key];
    delete draft.values[key];
    if (v !== undefined) {
      // Avoid creating an override when a global slider or switch returns to its default.
      const inherited =
        !key.includes(".") &&
        !own(saved().values, key) &&
        spec(key)?.type !== "color" &&
        v === value(key);
      if (!inherited) draft.values[key] = v;
    }
    if (live && !frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
    if (!live) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      paint();
      const { before } = pendingEdit;
      pendingEdit = null;
      if (!same(before, draft)) {
        remember(before);
        persist();
      }
      status();
    }
  }
  function switchTo(theme: Theme, id: string | null) {
    draft = copy(theme);
    selected = id;
    undo = [];
    redo = [];
    pendingEdit = null;
    paint();
    persist();
    render();
  }
  async function approve(title: string) {
    return uiConfirm({
      title: l(title),
      message: l(
        "Изменения текущего оформления будут заменены.|The current appearance changes will be replaced.",
      ),
      confirmText: l("Продолжить|Continue"),
    });
  }
  async function choose(base: string) {
    if (!ready || !own(presets, base)) return;
    if (
      !same(draft, saved()) &&
      !(await approve("Сменить оформление?|Switch appearance?"))
    ) {
      applyTheme(draft.base === "light" ? "light" : "dark");
      return;
    }
    switchTo(fresh(base), null);
  }
  async function refreshPhoto(key: string | null) {
    seenImage = key;
    photo.style.backgroundImage = "";
    if (!key) return;
    try {
      const uri = await api().load_wallpaper(key);
      if (seenImage !== key) return;
      photo.style.backgroundImage = 'url("' + uri + '")';
      syncWallpaperPreview();
    } catch (e) {
      if (seenImage === key) inform(e);
    }
  }
  function paint() {
    if (lastBase !== draft.base) {
      lastBase = draft.base;
      applyTheme(draft.base === "light" ? "light" : "dark");
    }
    const v = effective(),
      rules = [],
      vars = [];
    if (v.frost === "on")
      for (const key of Object.keys(v))
        if (key.startsWith("mask.") && v[key] === "on") delete v[key.slice(5)];
    if (own(draft.values, "panel") && !own(draft.values, "card"))
      v.card = v.panel;
    const colorVars = {
      bg: "bg",
      panel: "panel",
      card: "st-card panel2",
      input: "st-inset",
      menu: "menu-bg",
      line: "line st-line menu-line",
      accent: "accent accent2 blue",
      text: "text",
      muted: "muted muted2 st-sub",
      hover: "st-hover menu-hover",
      success: "green",
      danger: "danger",
    };
    for (const [k, list] of Object.entries(colorVars))
      if (own(v, k))
        for (const css of list.split(" ")) vars.push("--" + css + ":" + v[k]);
    for (const [k, c] of Object.entries(v))
      if (k.startsWith("tone.")) vars.push("--tone-" + k.slice(5) + ":" + c);
    for (const k of ["text", "muted", "accent", "line", "success", "danger"])
      if (own(v, k)) vars.push("--appearance-" + k + ":" + v[k]);

    const rootSelector =
      "body:is(body,#appearance-root):is(body,#appearance-root)";
    const prefix = rootSelector + " ";
    function rule(sel: string, decl: string) {
      if (!decl) return;
      const region = sel.match(/^:where\([^)]*,\[data-region=(\w+)\]\)(.*)$/);
      const scope =
        prefix +
        sel +
        (region
          ? "," + rootSelector + "[data-region=" + region[1] + "]" + region[2]
          : "");
      rules.push(scope + "{" + decl + "!important}");
    }
    const group = (id: string) => ":where(" + targets[id][1] + ")";
    const sidePanels = ":is(" + targets.sidebar[1] + ")";
    const shapes =
      ":where(" +
      [
        "buttons",
        "cards",
        "panels",
        "fields",
        "menus",
        "navigation",
        "user",
        "tip",
      ]
        .map((id) => targets[id][1])
        .join(",") +
      ")";
    const props: Record<string, string> = {
      button: "background",
      text: "color",
      line: "border-color",
      radius: "border-radius",
      width: "border-width",
      glass: "backdrop-filter",
      shadow: "box-shadow",
    };
    const shade = (c: string | number) =>
      value("shadowX") +
      "px " +
      value("shadowY") +
      "px " +
      value("shadowBlur") +
      "px color-mix(in srgb," +
      c +
      " " +
      value("shadowPower") +
      "%,transparent)";
    const states: Record<string, string> = {
      hover: ":is(:hover,[data-demo-hover]):not(:disabled)",
      active:
        ":is(:active,.active,.selected,[aria-expanded=true],[aria-pressed=true])",
      pressed: ":active:not(:disabled)",
      disabled: ":is(:disabled,[aria-disabled=true])",
    };
    function style(sel: string, p: string, x: string | number) {
      if (own(states, p)) rule(sel + states[p], "background:" + x);
      else
        rule(
          sel,
          props[p] +
            ":" +
            (p === "glass"
              ? "blur(" + x + "px)"
              : p === "radius" || p === "width"
                ? x + "px"
                : p === "shadow"
                  ? shade(x)
                  : x),
        );
      if (p === "text")
        rules.push(
          prefix +
            sel +
            "{--text:" +
            x +
            ";--muted:" +
            x +
            ";--st-sub:" +
            x +
            ";--appearance-text:" +
            x +
            ";--appearance-muted:" +
            x +
            "}",
        );
      if (p === "width" && Number(x) > 0) rule(sel, "border-style:solid");
    }
    for (const [p, id] of [
      ["panel", "panels"],
      ["card", "cards"],
      ["input", "fields"],
      ["menu", "menus"],
      ["button", "buttons"],
      ["tip", "tip"],
    ])
      if (own(v, p)) rule(group(id), "background-color:" + v[p]);
    if (own(v, "panel")) rule(sidePanels, "--sidebar-surface:" + v.panel);
    if (presets[draft.base].card)
      rule(group("user"), "background-color:" + v.card);
    if (v.frost !== "on")
      for (const p of ["hover", "active", "pressed", "disabled"])
        if (own(v, p)) style(group("buttons"), p, v[p]);
    for (const p of ["radius", "width", "glass"])
      if (own(v, p)) style(shapes, p, v[p]);
    if (value("glassMode") === "off") style(shapes, "glass", 0);
    if (
      [
        "shadowMode",
        "shadow",
        "shadowX",
        "shadowY",
        "shadowBlur",
        "shadowPower",
      ].some((k) => own(v, k))
    )
      style(shapes, "shadow", value("shadow"));
    if (v.icon)
      rule(":where(svg.ico,.settings-icon,button svg)", "color:" + v.icon);
    if (v.scroll) {
      rule(
        ":not(.sidebar-chat-list)::-webkit-scrollbar-thumb",
        "background:" + v.scroll,
      );
      rule(
        ":where(*):not(.sidebar-chat-list)",
        "scrollbar-color:" + v.scroll + " transparent",
      );
      rule(".sidebar-chat-list", "--sb-thumb:" + v.scroll);
    }
    if (v.selection) rule("::selection", "background:" + v.selection);
    if (v.success) rule(".connection i.online", "background:" + v.success);
    if (v.danger) rule(".window-close:hover", "background:" + v.danger);
    if (v.accent) rule(".switch input:checked+span", "background:" + v.accent);
    if (["gradA", "gradB", "angle", "gradientPower"].some((k) => own(v, k))) {
      const stop = (k: string) =>
        "color-mix(in srgb," +
        value(k) +
        " " +
        value("gradientPower") +
        "%, transparent)";
      if (own(v, "angle")) vars.push("--ap-angle:" + v.angle + "deg");
      if (own(v, "gradA") || own(v, "gradientPower"))
        vars.push("--ap-start:" + stop("gradA"));
      if (own(v, "gradB") || own(v, "gradientPower"))
        vars.push("--ap-end:" + stop("gradB"));
      rule("#kg stop:first-child", "stop-color:" + stop("gradA"));
      rule("#kg stop:last-child", "stop-color:" + stop("gradB"));
    }
    function applyTargetOverrides() {
      for (const id of Object.keys(targets))
        for (const p of [
          "button",
          "text",
          "line",
          "radius",
          "width",
          "glass",
          "shadow",
          "hover",
          "active",
          "pressed",
          "disabled",
        ]) {
          const k = "part." + id + "." + p;
          if (own(v, k))
            style(
              group(id),
              p,
              p === "glass" && value("glassMode") === "off" ? 0 : v[k],
            );
        }
    }
    if (v.frost !== "on") applyTargetOverrides();
    if (v.frost === "on") vars.push("--frost-blur:" + value("frostBlur") + "px");
    rules.unshift(
      ":root,body:is(body,#appearance-root){" + vars.join(";") + "}",
    );
    for (const id of ["panels", "sidebar"]) {
      const color = v["part." + id + ".button"];
      if (color) rule(sidePanels, "--sidebar-surface:" + color);
    }
    if (v.focus)
      rule(group("fields") + ":focus-within", "border-color:" + v.focus);
    if (v.shadowMode === "off") rule(shapes, "box-shadow:none");
    for (const [key, selector] of [
      ["hover", ".switch:hover span"],
      ["active", ".switch input:checked+span"],
    ]) {
      const color = v["part.toggle." + key];
      if (color) rule(selector, "background:" + color);
    }
    if (v["part.toggle.text"])
      rule(".switch span::after", "background:" + v["part.toggle.text"]);
    const hasImage = !!draft.image && value("wallImage") === "on";
    const area = hasImage ? String(value("area")) : "main";
    document.body.dataset.wallpaperArea = hasImage ? area : "";
    const host = area === "window" ? document.body : main;
    if (wallpaper.parentNode !== host) host.prepend(wallpaper);
    wallpaper.hidden = !hasImage;
    if (hasImage && area !== "window")
      rule(
        ".topbar",
        "background:" +
          (v["part.topbar.button"] ||
            v["part.panels.button"] ||
            v.panel ||
            value("bg")),
      );
    if (hasImage) {
      const wholeWindow = area === "window";
      for (const id of wholeWindow ? ["sidebar", "topbar", "windowbar"] : ["sidebar"]) {
        const color =
          v["part." + id + ".button"] ||
          v["part.panels.button"] ||
          value("panel");
        const custom = v["part." + id + ".button"] || v["part.panels.button"];
        const wash =
          custom || "color-mix(in srgb," + color + " 40%,transparent)";
        const surface = ":is(" + (wholeWindow ? targets[id][1] : codePanels) + ")";
        rule(surface, "background:" + wash);
        if (id === "sidebar") rule(surface, "--sidebar-surface:" + wash);
      }
    }
    if (v["part.chatButtons.text"])
      rule(
        ":where(.composer button,.message-actions button) svg",
        "color:" + v["part.chatButtons.text"],
      );
    regionRules(v, rule);
    document.body.dataset.frost = v.frost === "on" ? "on" : "off";
    if (v.frost === "on") {
      const mix = (color: string | number, percent: string | number) =>
        "color-mix(in srgb," + color + " " + percent + "%,transparent)";
      const glassCards = targets.cards[1] + ",.message .message-content";
      const glassMenus = targets.menus[1] + ",.tooltip,.ap-color-popup";
      for (const [selectors, k] of [
        [
          targets.panels[1] + ",.ap-glass-demo .ap-wall-side,.ap-glass-demo .ap-wall-header",
          "panel",
        ],
        [glassCards, "card"],
        [glassMenus, "menu"],
        [
          ".settings-tab.active,.sidebar-chat.active,.nav-item.active,.float-item.selected",
          "active",
        ],
      ]) {
        const sel = ":where(" + selectors + ")";
        rule(sel, "background-color:" + mix(value(k), value("surfaceAlpha")));
        if (k === "panel")
          for (const surface of [sidePanels, ".topbar"])
            rule(
              surface,
              "background-color:" + mix(value(k), value("surfaceAlpha")),
            );
        rule(sel, "backdrop-filter:blur(var(--frost-blur))");
      }
      const reply = ".message.assistant .message-content";
      rule(reply, "padding:11px 15px");
      rule(reply + " > :first-child", "margin-top:0");
      rule(reply + " > :last-child", "margin-bottom:0");
      rule(reply, "border-width:1px");
      rule(reply, "border-style:solid");
      rule(reply, "border-radius:5px 15px 15px 15px");
      rule(".mini-chat " + reply, "padding:.9cqw 1.4cqw");
      // A filter on the parent would isolate nested glass from the wallpaper.
      const layered = ":is(.topbar:has(.task-slot.is-open),.task-card,.model-card,.set-group:has(.switch))";
      rule(layered, "backdrop-filter:none");
      rule(layered + "::before", "backdrop-filter:blur(var(--frost-blur))");
      const buttons =
        ":where(" +
        buttonSelector +
        ":not(.seg button),.ap-glass-demo .ap-wall-side b)";
      const fields =
        ":where(.composer,.mini-input,.modal-input,.custom-model-input input,.set-control input:not([type=checkbox],[type=range]),textarea:not(.composer textarea),.search-input,.ap-code)";
      const opacity = Number(value("buttonAlpha"));
      const fieldOpacity = Number(value("fieldAlpha"));
      const hover = Number(value("hoverAlpha"));
      const blur = Number(value("frostBlur"));
      const light = draft.base === "light";
      // 100% is the strongest translucent tint. Only surfaces can become opaque.
      const tint = (key: string) =>
        "color-mix(in srgb," +
        value(key) +
        ",white " +
        (light ? 35 : 60) +
        "%)";
      const fill = (key: string, strength: number) =>
        mix(tint(key), strength * (light ? 0.46 : 0.3));
      rule(fields, "background:" + fill("input", fieldOpacity));
      rule(".composer textarea", "background:transparent");
      rule(":is(.composer,.mini-input)", "border-color:transparent");
      rule(".composer", "box-shadow:none");
      rule(".sidebar-chats-heading", "color:#fff");
      // A segmented control has one sliding selection behind transparent labels.
      const buttonFill = fill("button", opacity);
      rule(".seg", "background:" + buttonFill);
      rule(".seg button", "background:transparent");
      rule(".seg button", "backdrop-filter:none");
      if (v.accent) rule(".seg-thumb", "background:" + v.accent);
      rule(buttons, "--glass-fill:" + buttonFill);
      for (const key of ["active", "pressed", "disabled"])
        if (own(v, key))
          rule(
            buttons + ":where(" + states[key] + ")",
            "--glass-fill:" + fill(key, opacity),
          );
      const accentFill = mix(value("accent"), opacity * 0.65);
      rule(
        ":where(.send-button:not(.stop),.set-button.primary,.primary-button)",
        "--glass-fill:" + accentFill,
      );
      rule(
        ".history-remove",
        "--glass-fill:" + mix(value("danger"), opacity * (light ? 0.4 : 0.65)),
      );
      rule(buttons, "background-color:var(--glass-fill)");
      rule(".ap-glass-demo .mini-input::after", "background:" + accentFill);
      rule(buttons, "box-shadow:none");
      // Layer hover over the resting tint so zero hover leaves the button unchanged.
      rule(
        buttons +
          ":is(:hover,[data-demo-hover],:where(.float-item:focus-visible)):where(:not(:disabled))",
        "background-color:color-mix(in srgb,var(--glass-fill)," +
          tint("hover") +
          " " +
          hover * 0.3 +
          "%)",
      );
      const sheen =
        "linear-gradient(180deg," +
        mix("#fff", ((light ? 70 : 16) * opacity) / 100) +
        "," +
        mix("#fff", ((light ? 15 : 3) * opacity) / 100) +
        ")";
      // Paint the gradient once across transparent borders, without a repeated bright edge.
      const shaded = buttons + ":where(:not(.cs-btn,.model-btn))";
      rule(shaded, "background-image:" + (opacity ? sheen : "none"));
      rule(shaded, "background-origin:border-box");
      rule(shaded, "background-repeat:no-repeat");
      const glassHosts = `:where(${targets.panels[1]},${glassCards},.composer,${glassMenus},.ap-glass-demo) *`;
      const controlBlur = (strength: number) =>
        "backdrop-filter:" +
        (strength ? "blur(" + (blur * strength) / 100 + "px)" : "none");
      rule(buttons + ":not(" + glassHosts + ")", controlBlur(opacity));
      rule(fields + ":not(" + glassHosts + ")", controlBlur(fieldOpacity));
      rule(".ap-glass-demo .mini-input", controlBlur(fieldOpacity));
      rule(".task-cancel", controlBlur(opacity));
      rule(":is(.task-cancel,.task-cancel svg)", "color:#fff");
      const customLine = own(v, "line");
      const rim = customLine
        ? v.line
        : draft.base === "light"
          ? "#1e2330"
          : "#ffffff";
      const border = (key: string) => mix(rim, value(key));
      const panelLine = border("panelBorderAlpha");
      rule(".sidebar", "border-right-color:" + panelLine);
      rule(".kc-panel", "border-left-color:" + panelLine);
      rule(".kc-terminal", "border-top-color:" + panelLine);
      rule(".topbar", "border-bottom-color:" + panelLine);
      rule(
        `:where(${glassCards},${glassMenus},.studio-preview,.ap-image-position,.ap-position-map,.ap-position):where(:not(button,.metric-card))`,
        "border-color:" + panelLine,
      );
      rule(
        ":where(.set-row,.metric-options,.studio-right .ap-editor,.chat-style-label,.task-details-body,.tooltip .tip-sub)",
        "border-top-color:" + panelLine,
      );
      rule(
        ".ap-glass-demo .ap-wall-side",
        "border-right:1px solid " + panelLine,
      );
      rule(
        ".ap-glass-demo .ap-wall-header",
        "border-bottom:1px solid " + panelLine,
      );
      const controlLine = border("buttonBorderAlpha");
      for (const selector of [
        buttons,
        fields,
        ":where(.seg,.metric-card,.num-steps)",
      ])
        rule(selector, "border-color:" + controlLine);
      // Keep hoverAlpha independent of buttonAlpha on controls without a resting fill.
      const plain =
        `:where(${plainButtonSelector})` +
        ":where(:not(:active,.active,.selected,.open,.recording,.composer-model-trigger[aria-expanded=true],[aria-pressed=true]))";
      rule(plain, "--glass-fill:transparent");
      rule(plain, "background-image:none");
      rule(plain, "backdrop-filter:none");
      rule(".ap-profiles-link", "border-top-color:" + panelLine);
      rule(
        ":where(.sb-toggle,.attachment-type,.sidebar-chat:not(.active,:hover,[data-demo-hover]))",
        "border-color:transparent",
      );
      const iconButtons = ":where(.sb-toggle,.composer .tool-button:not(.recording))";
      rule(iconButtons, "color:white");
      rule(iconButtons + " svg", "color:white");
      rule(
        ".attachment-type::before",
        "background:linear-gradient(90deg," +
          mix("#fff", hover * 0.16) +
          "," +
          mix("#fff", hover * 0.05) +
          ")",
      );
      rule(
        ":is(.chat-dots,.nav-item)",
        "backdrop-filter:blur(" + ((blur + 8) * opacity) / 100 + "px)",
      );

      rule(
        ":is(.composer:focus-within,.cs-btn:is(:focus,[aria-expanded=true]),.modal-input:focus,.search-input:focus,.set-control :is(input,textarea):focus)",
        "box-shadow:none",
      );
      rule(".composer:focus-within", "border-color:transparent");
      rule(".cs-btn:focus-visible", "outline:1px solid currentColor");
      rule(
        ":is(.chat-options label,.chat-style-label,.chat-options small)",
        "color:white",
      );
      applyTargetOverrides();
    }
    if (
      v.frost === "on" ||
      v["local.settings.bg"] ||
      v["local.regionsettings.surface"] ||
      v.card ||
      v.panel ||
      v["part.settings.button"]
    )
      rule(":where(.set-group .set-row.sub)", "background:transparent");
    localRules(v, rule);
    const css = rules.join("\n");
    if (sheet.textContent !== css) sheet.textContent = css;
    if (studio) {
      studio.live.textContent = css;
      studio.body.dataset.frost = document.body.dataset.frost;
      studio.body.classList.toggle("light", draft.base === "light");
    }
    glow.hidden = value("wallImage") === "on";
    const customGlow =
      glow.hidden ||
      [
        "glowMode",
        "glowPower",
        "glowColor",
        "glowBlur",
        "glowX",
        "glowY",
        "glowSize",
      ].some((k) => own(v, k));
    main.classList.toggle("appearance-layered", Boolean(customGlow));
    if (customGlow) {
      glow.style.background =
        "radial-gradient(ellipse at " +
        value("glowX") +
        "% " +
        value("glowY") +
        "%," +
        value("glowColor") +
        " 0,transparent " +
        value("glowSize") +
        "%)";
      glow.style.opacity = String(
        value("glowMode") === "off" ? 0 : Number(value("glowPower")) / 100,
      );
      glow.style.filter = "blur(" + value("glowBlur") + "px)";
    }
    if (seenImage !== draft.image) refreshPhoto(draft.image);
    if (draft.image) {
      photo.style.backgroundSize =
        { fill: "100% 100%", none: "auto" }[value("fit")] ||
        String(value("fit"));
      photo.style.backgroundPosition = value("x") + "% " + value("y") + "%";
      photo.style.transformOrigin = photo.style.backgroundPosition;
      photo.style.transform = "scale(" + Number(value("zoom")) / 100 + ")";
      photo.style.filter =
        "blur(" +
        value("blur") +
        "px) brightness(" +
        value("brightness") +
        "%) contrast(" +
        value("contrast") +
        "%) saturate(" +
        value("saturation") +
        "%)";
      photo.style.opacity = String(Number(value("opacity")) / 100);
      tint.style.background =
        "linear-gradient(" +
        value("tint") +
        "," +
        value("tint") +
        "),rgb(0 0 0 / " +
        value("dim") +
        "%)";
    }
    tint.hidden = !draft.image;
    syncWallpaperPreview();
  }

  const picked: Record<string, string> = {};
  let summary: HTMLElement,
    undoButton: HTMLButtonElement,
    redoButton: HTMLButtonElement,
    saveButton: HTMLButtonElement;
  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls?: string,
    text?: string,
  ): HTMLElementTagNameMap[K];
  function el(tag: string, cls = "", text = "") {
    const node = tag === "button" ? makeButton() : document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  }
  function button(label: string, fn: () => void, cls = "set-button") {
    const b = el("button", cls, l(label));
    b.type = "button";
    b.onclick = async () => {
      try {
        await fn();
      } catch (err) {
        inform(err);
      }
    };
    return b;
  }
  function status() {
    if (!mounted) return;
    const profile = profiles.find((p) => p.id === selected),
      dirty = hasUnsavedChanges();
    if (!dirty) undo = [];
    summary.textContent =
      (profile?.name || names[draft.base]) +
      (dirty ? " · " + l("Есть изменения|Edited") : "");
    undoButton.disabled = !dirty || !undo.length;
    redoButton.disabled = !redo.length;
    saveButton.disabled = Boolean(profile) && !dirty;
  }
  let page = "home";
  const routes: Record<string, string[]> = {
    general: [
      "Общий стиль|General style",
      "Цвета текста, акценты, рамки и скругления|Text colors, accents, borders and corners",
      "◈",
    ],
    glass: [
      "Стеклянный эффект|Glass effect",
      "Прозрачность кнопок и панелей, размытие фона|Button and panel opacity, background blur",
      "◇",
    ],
    wallpaper: [
      "Обои и фон|Wallpaper and background",
      "Цвет фона, обои и свечение|Background color, wallpaper and glow",
      "▧",
    ],
    chat: [
      "Чат|Chat",
      "Сообщения, поле ввода, кнопки и карточки|Messages, composer, buttons and cards",
      "◌",
    ],
    sidebar: [
      "Боковая панель|Sidebar",
      "Список чатов, новый чат и мониторинг|Conversations and system monitoring",
      "◫",
    ],
    top: [
      "Верхняя панель|Header",
      "Оформление шапки и выбора модели|Header and model picker appearance",
      "▤",
    ],
    settings: [
      "Настройки приложения|Application settings",
      "Оформление вкладок, полей и переключателей|Tab, field and switch appearance",
      "⚙",
    ],
    menus: [
      "Меню и подсказки|Menus and tooltips",
      "Меню, подсказки и всплывающие окна|Menus, tooltips and dialogs",
      "⠿",
    ],
  };
  function navigate(next: string) {
    const from = page;
    visitPage(() => {
      page = next;
      render();
    });
    const view = panel.closest(".view");
    if (view) view.scrollTop = 0;
    const target =
      next === "home"
        ? panel.querySelector<HTMLElement>('[data-route="' + from + '"]')
        : panel.querySelector<HTMLElement>(".ap-back");
    target?.focus({ preventScroll: true });
  }
  function section(title: string) {
    const body = el("section", "set-group ap-group ap-card");
    body.append(el("h3", "", l(title)));
    panel.append(body);
    return body;
  }
  function toolbar() {
    const row = el("div", "ap-toolbar");
    summary = el("small", "ap-current");
    undoButton = button("Отменить|Undo", () => historyStep(true));
    redoButton = button("Вернуть|Redo", () => historyStep(false));
    saveButton = button("Сохранить профиль|Save profile", save);
    row.append(summary, undoButton, redoButton, saveButton);
    panel.append(row);
  }
  function landscape(area: string) {
    const art = el("span", "ap-landscape");
    const picture =
      '<rect width="200" height="128" fill="#77759f"/><circle cx="158" cy="33" r="13" fill="#e1cce0"/><path d="M0 112 56 50 82 79 113 40 200 112V128H0Z" fill="#515376"/><path d="m0 112 42-39 41 36 58-48 59 45v22H0Z" fill="#343a59"/>';
    art.innerHTML =
      '<svg viewBox="0 0 200 128" preserveAspectRatio="none" aria-hidden="true">' +
      picture +
      (area === "window"
        ? ""
        : '<rect x="48" width="152" height="19" fill="#232632"/>') +
      (area === "main"
        ? '<rect width="48" height="128" fill="#292c36"/>'
        : '<rect width="48" height="128" opacity=".22"/>') +
      '<circle cx="9" cy="9" r="3" fill="#b3a5ff"/><path d="M9 35h29M9 45h23M9 55h27" stroke="#adadbf" stroke-width="3" stroke-linecap="round"/><rect x="68" y="106" width="110" height="13" rx="4" fill="#222331"/></svg>';
    return art;
  }
  function renderWallpaper() {
    const image = value("wallImage") === "on",
      tabs = actions(panel);
    tabs.classList.add("ap-wall-tabs");
    for (const [id, title] of [
      ["off", "Цвет|Color"],
      ["on", "Изображение|Image"],
    ]) {
      const b = button(title, () => {
        if (id !== value("wallImage")) {
          change("wallImage", id);
          paint();
          render();
        }
      });
      b.setAttribute("aria-pressed", String(id === value("wallImage")));
      tabs.append(b);
    }
    const card = section(
      image ? "Текущие обои|Current wallpaper" : "Основной фон|Canvas",
    );
    if (image) {
      const miniature = el("div", "ap-wall-sample");
      card.append(miniature);
      const upload = filePicker(
        card,
        "image/png,image/jpeg,image/webp",
        draft.image ? "Заменить|Replace" : "Выбрать изображение|Choose image",
        async (f) => {
          if (f.size > 18 * 1024 ** 2)
            throw Error(
              l("Максимальный размер фона — 18 МБ|Wallpaper limit is 18 MB"),
            );
          const owner = draft,
            id = await validImage(await readURI(f));
          if (owner !== draft || draft.image === id) return;
          remember();
          draft.image = id;
          paint();
          persist();
          render();
        },
      );
      const row = actions(
        card,
        el("strong", "", l("Фоновое изображение|Background image")),
        upload,
      );
      if (draft.image)
        row.append(
          button("Удалить|Remove", () => {
            remember();
            draft.image = null;
            paint();
            persist();
            render();
          }),
        );
      const areas = section("Область применения|Wallpaper area");
      editBox(areas, "area");
      const settings = section("Настройка изображения|Image settings");
      settings.classList.add("ap-image-settings");
      for (const key of ["zoom", "dim", "blur", "fit"]) editBox(settings, key);
      const position = el("fieldset", "ap-image-position");
      position.append(
        el("legend", "", l("Положение изображения|Image position")),
      );
      const map = el("div", "ap-position-map");
      map.setAttribute("aria-hidden", "true");
      map.append(el("i"));
      position.append(map);
      settings.append(position);
      for (const key of ["x", "y"]) editBox(position, key);
      actions(
        settings,
        button("Сбросить настройки изображения|Reset image settings", () =>
          resetCategory(["zoom", "dim", "blur", "fit", "x", "y"]),
        ),
      );
    } else {
      card.firstElementChild?.remove();
      const sample = el("div", "ap-wall-sample ap-color-sample");
      card.append(sample);
      editBox(card, "bg");
    }
    syncWallpaperPreview();
    if (image) return;
    const details = el(
      "details",
      "set-group ap-group ap-section ap-glow-settings",
    );
    const heading = el("summary");
    heading.append(
      el("strong", "", l("Фоновое свечение|Background glow")),
      el(
        "small",
        "",
        l(
          "Цвет, интенсивность, размер и положение|Color, intensity, size and position",
        ),
      ),
    );
    details.append(heading);
    for (const key of [
      "glowMode",
      "glowColor",
      "glowPower",
      "glowSize",
      "glowBlur",
      "glowX",
      "glowY",
    ])
      editBox(details, key);
    if (value("glowMode") === "off")
      for (const row of details.querySelectorAll(
        ".ap-editor:not([data-key=glowMode])",
      ))
        (row as HTMLElement).inert = true;
    details.open = glowExpanded;
    details.ontoggle = () => {
      if (details.isConnected) glowExpanded = details.open;
    };
    panel.append(details);
  }
  let glowExpanded = false;
  function syncWallpaperPreview() {
    const dot = panel.querySelector<HTMLElement>(".ap-position-map i");
    if (dot) {
      dot.style.left = value("x") + "%";
      dot.style.top = value("y") + "%";
    }
    if (studio?.body.dataset.region === "chat") {
      const bg = studio.body.querySelector<HTMLElement>(
        ".chat-sample-backdrop",
      );
      if (bg) {
        bg.replaceChildren(
          photo.cloneNode(),
          tint.cloneNode(),
          glow.cloneNode(),
        );
        const image = !!draft.image && value("wallImage") === "on";
        bg.children[0].toggleAttribute("hidden", !image);
        bg.children[1].toggleAttribute("hidden", !image);
        bg.children[2].toggleAttribute("hidden", value("wallImage") === "on");
        bg.style.background = getComputedStyle(main).background;
      }
    }
    const sample = panel.querySelector<HTMLElement>(".ap-wall-sample");
    if (!sample) return;
    sample.style.backgroundColor = String(value("bg"));
    sample.dataset.area = String(value("area"));
    const g = glow.cloneNode() as HTMLElement;
    sample.replaceChildren(wallpaper.cloneNode(true), g);
    if (sample.classList.contains("ap-color-sample")) {
      const title = el("div", "mini-welcome");
      title.append(
        el("strong", "", "Kernel AI"),
        el("span", "", l("Ваш локальный AI-помощник|Your local AI assistant")),
      );
      sample.append(title);
    } else {
      if (wallpaper.hidden && sample.classList.contains("ap-glass-demo"))
        sample.prepend(landscape("window"));
      const frame = el("div", "ap-wall-frame");
      const side = el("div", "ap-wall-side");
      side.append(
        el("b", "", l("+ Новый чат|+ New chat")),
        el("span", "mini-lines"),
        el("span", "mini-metrics"),
      );
      side.prepend(el("strong", "mini-brand", "K   Kernel AI"));
      const header = el("div", "ap-wall-header", l("Чат|Chat"));
      header.append(el("span", "", "—  □  ×"));
      const chat = el("div", "mini-chat");
      chat.setAttribute("aria-hidden", "true");
      const messages = el("div", "messages");
      messages.append(
        createMessage("user", l("Привет! Как дела?|Hi! How are you?")).wrap,
        createMessage(
          "assistant",
          l("Привет! Чем могу помочь?|Hello! How can I help?"),
        ).wrap,
      );
      chat.append(
        messages,
        el("div", "mini-input", l("Напишите сообщение…|Write a message…")),
      );
      // These snapshots have no actions, but should still demonstrate hover.
      for (const button of chat.querySelectorAll("button"))
        button.tabIndex = -1;
      frame.append(side, header, chat);
      sample.append(frame);
    }
    g.hidden = value("wallImage") === "on";
    g.style.background =
      "radial-gradient(ellipse at " +
      value("glowX") +
      "% " +
      value("glowY") +
      "%," +
      value("glowColor") +
      " 0,transparent " +
      value("glowSize") +
      "%)";
    g.style.opacity = String(
      value("glowMode") === "off" ? 0 : Number(value("glowPower")) / 100,
    );
  }
  function cloneExample(selector: string) {
    const original = document.querySelector<HTMLElement>(selector);
    if (!original) return "";
    const copy = original.cloneNode(true) as HTMLElement;
    for (const node of [copy, ...copy.querySelectorAll("*")]) {
      for (const attr of [...node.attributes])
        if (
          /^(on|data-(?!kernel-button$)|aria-controls|tabindex|autofocus|style$)/.test(
            attr.name,
          )
        )
          node.removeAttribute(attr.name);
      node.classList.remove(
        "pywebview-drag-region",
        "collapsed",
        "is-disabled",
      );
      if (node.matches("input[type=file]")) node.remove();
      node.removeAttribute("inert");
      if (
        node instanceof HTMLInputElement ||
        node instanceof HTMLTextAreaElement
      )
        node.value = "";
    }
    return copy.outerHTML;
  }
  function previewMarkup() {
    return preview(page, chatStage, l, cloneExample, createMessage);
  }
  function makePreview(parent: HTMLElement) {
    const host = el("div", "studio-preview");
    parent.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const stylesReady = Promise.all(
      Array.from(
        document.querySelectorAll<HTMLElement>("head link[rel=stylesheet]"),
        (link) =>
          new Promise((resolve) => {
            const clone = link.cloneNode() as HTMLLinkElement;
            clone.onload = clone.onerror = resolve;
            shadow.append(clone);
          }),
      ),
    );
    const live = el("style"),
      layout = el("style");
    layout.textContent =
      "*,*::before,*::after{transition:none!important}body{display:grid!important;gap:10px;height:auto;width:100%;padding:10px;overflow:hidden;border-radius:12px;box-sizing:border-box}.sidebar{display:flex;width:100%;padding:9px;gap:5px;border-radius:10px}.brand{padding:4px}.side-label{margin-top:8px}.metric-card{width:100%;margin:0}.sidebar .new-chat{min-height:36px}.sidebar-chat{width:100%}.topbar,.windowbar{height:auto;min-height:34px;padding:4px;flex-wrap:wrap}.welcome{margin:0}.welcome h1{font-size:21px}.composer{width:100%;margin:0;padding:4px;flex-wrap:wrap;min-width:0;max-width:100%}.composer textarea{min-width:0;width:100%;flex:auto}.float-menu,.modal,.tooltip{display:block;position:static;opacity:1;visibility:visible;transform:none;width:auto;max-width:100%;pointer-events:auto}.set-row{padding:6px;gap:4px;flex-wrap:wrap}.set-select{min-width:0}.settings-tabs{position:static}.settings-panel{display:block}.connection{margin:0}.ap-picked:not([data-demo-hover]){outline:2px solid #a798ff!important;outline-offset:-2px;box-shadow:inset 0 0 0 3px #201939!important} [data-part]{cursor:pointer!important}[data-demo-hover]{scroll-margin-block:14px}";
    const body = el(
      "body",
      document.body.classList.contains("light") ? "light" : "",
    );
    host.setAttribute(
      "aria-label",
      l("Интерактивный предпросмотр|Interactive preview"),
    );
    body.dataset.region = page;
    body.dataset.frost = document.body.dataset.frost;
    body.innerHTML = previewMarkup();
    if (page === "top" || page === "chat") {
      const width = page === "top" ? 650 : 0;
      layout.textContent +=
        ".topbar,.windowbar{flex-wrap:nowrap;white-space:nowrap}.windowbar{height:38px}.composer{flex-wrap:nowrap;align-items:center}.composer .attachments:empty{display:none}.composer textarea{width:auto;flex:1;min-width:0}";
      if (page === "chat") {
        body.prepend(el("div", "chat-sample-backdrop"));
        layout.textContent +=
          "body{position:relative;isolation:isolate;min-height:220px;align-content:space-between}.chat-sample-backdrop,.chat-sample-backdrop>div{position:absolute;inset:0;pointer-events:none;background-repeat:no-repeat}.chat-sample-backdrop{overflow:hidden;z-index:-1}.welcome{width:100%;max-width:none}.welcome h1{font-size:23px;margin:6px}.message-actions{display:flex;justify-content:flex-start}";
      }
      const fit = () => {
        body.style.width = width ? width + "px" : "100%";
        body.style.zoom = String(
          width ? Math.min(1, host.clientWidth / width) : 1,
        );
      };
      const observer = new ResizeObserver(fit);
      observer.observe(host);
      studioObserver = observer;
      fit();
    }
    const logo = document.querySelector<HTMLElement>("body>svg");
    if (logo) body.prepend(logo.cloneNode(true));
    if (page === "chat") {
      const picker = body.querySelector<HTMLElement>(".model-picker");
      if (picker) picker.hidden = false;
    }
    for (const n of body.querySelectorAll<HTMLElement>(
      "button,input,textarea,select",
    ))
      n.tabIndex = -1;
    shadow.append(layout, live, body);
    studio = { body, live, stylesReady };
    live.textContent = sheet.textContent;
    syncWallpaperPreview();
    return body;
  }
  function objectEditor() {
    const ids =
      page === "chat"
        ? [
            "regionchat",
            ...(chatStage === "welcome"
              ? ["welcome"]
              : ["user", "reply", "actions", "files"]),
            "input",
            "send",
            "attach",
            "model",
          ]
        : sectionParts[page];
    if (page === "chat") {
      const row = actions(panel);
      row.classList.add("chat-stage-tabs");
      for (const [id, title] of [
        ["welcome", "Стартовый экран|Welcome"],
        ["messages", "Переписка|Conversation"],
      ]) {
        const b = button(title, () => {
          if (id === chatStage) return;
          visitPage(() => {
            chatStage = id;
            render();
          });
        });
        b.setAttribute("aria-pressed", String(id === chatStage));
        row.append(b);
      }
    }
    if (page !== "chat")
      panel.append(
        el(
          "p",
          "set-note",
          l(
            "Выберите элемент в предпросмотре или в списке.|Choose an element in the preview or list.",
          ),
        ),
      );
    const columns = el("div", "studio-columns"),
      left = el("div", "studio-left"),
      right = el("div", "studio-right");
    columns.classList.toggle("studio-wide-preview", page === "top");
    if (page === "chat") columns.classList.add("studio-chat");
    columns.append(left, right);
    panel.append(columns);
    if (page !== "chat")
      left.append(el("strong", "", l("Предпросмотр|Preview")));
    const preview = makePreview(left),
      list = el("div", "studio-list"),
      editor = el("section", "set-group ap-group");
    right.append(list, editor);
    const chatGroups: Record<string, string[]> = {
      model: ["Выбор модели|Model picker"],
      regionchat: ["Общее оформление|Appearance"],
      welcome: ["Приветствие|Welcome"],
      user: ["Сообщения пользователя|User messages"],
      reply: ["Ответы ассистента|Assistant replies"],
      actions: ["Действия и вложения|Actions and attachments", "files"],
      input: ["Поле ввода|Composer"],
      send: ["Кнопки|Buttons", "attach"],
    };
    const groupFor = (id: string) =>
      page === "chat"
        ? Object.keys(chatGroups).find((k) =>
            chatGroups[k].slice(1).includes(id),
          ) || id
        : id;
    const choose = (id: string) => {
      const group = groupFor(id);
      selections[page] = id;
      preview.classList.toggle("ap-picked", id.startsWith("region"));
      for (const n of preview.querySelectorAll("[data-demo-hover]"))
        n.removeAttribute("data-demo-hover");
      for (const n of preview.querySelectorAll<HTMLElement>("[data-part]"))
        n.classList.toggle("ap-picked", n.dataset.part === id);
      for (const b of list.children)
        b.setAttribute(
          "aria-pressed",
          String(b.getAttribute("data-part") === group),
        );
      editor.replaceChildren(
        el(
          "h3",
          "",
          l(page === "chat" ? chatGroups[group][0] : parts[id].title),
        ),
      );
      const members =
        page === "chat" ? [group, ...chatGroups[group].slice(1)] : [id];
      for (const member of members) {
        const id = member;
        if (members.length > 1) editor.append(el("h4", "", l(parts[id].title)));
        const keys = parts[id].keys.map((k) => "local." + id + "." + k);
        for (const key of keys) editBox(editor, key);
        const part = parts[id];
        const hoverKey = part.keys.find((k) => k === "hover" || k === "hoverIcon");
        const controls = actions(editor);
        controls.classList.add("studio-actions");
        if (hoverKey) {
          const targets = hoverTargets(preview, part.overrides[hoverKey] || part.selector);
          const show = "Показать наведение|Preview hover";
          const toggle = button(show, () => {
            const on = toggle.getAttribute("aria-pressed") !== "true";
            for (const target of targets) target.toggleAttribute("data-demo-hover", on);
            if (on) {
              targets[0]?.scrollIntoView({
                block: "nearest",
                inline: "nearest",
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
              });
            }
            toggle.setAttribute("aria-pressed", String(on));
            toggle.textContent = l(on ? "Скрыть наведение|Hide hover" : show);
          });
          toggle.setAttribute("aria-pressed", "false");
          toggle.disabled = !targets.length;
          controls.append(toggle);
        }
        controls.append(
          button("Сбросить элемент|Reset element", () => resetCategory(keys)),
        );
      }
    };
    for (const id of ids) {
      const p = parts[id];
      if (groupFor(id) === id) {
        const b = button(
          page === "chat" ? chatGroups[id][0] : p.title,
          () => choose(id),
          "set-button studio-item",
        );
        b.dataset.part = id;
        list.append(b);
      }
      for (const n of preview.querySelectorAll<HTMLElement>(p.selector))
        n.dataset.part = id;
    }
    // Cancel native controls, including opening a file picker, before handling selection.
    preview.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        const id =
          event.target instanceof Element &&
          event.target.closest("[data-part]")?.getAttribute("data-part");
        if (id) choose(id);
      },
      true,
    );
    preview.addEventListener("pointerdown", (e) => e.preventDefault());
    choose(ids.includes(selections[page]) ? selections[page] : ids[0]);
    required(studio).stylesReady.then(() => {
      if (studio?.body === preview && !editor.contains(document.activeElement))
        choose(selections[page]);
    });
  }
  function select(
    parent: HTMLElement,
    items: string[][],
    id: string,
    fn: (id: string) => void,
    label: string,
  ) {
    const node = el("select", "set-select");
    node.setAttribute("aria-label", l(label));
    for (const [key, name] of items) node.add(new Option(name, key));
    node.value = id;
    parent.append(node);
    enhanceSelect(node);
    required(node.parentElement?.querySelector("button")).setAttribute(
      "aria-label",
      l(label),
    );
    node.onchange = () => fn(node.value);
    return node;
  }
  function actions(parent: HTMLElement, ...buttons: HTMLElement[]) {
    const row = el("div", "ap-actions");
    row.append(...buttons);
    parent.append(row);
    return row;
  }
  function editBox(parent: HTMLElement, key: string) {
    const s = required(spec(key), key),
      v = value(key),
      box = el("div", "ap-editor"),
      label = l(
        key.startsWith("local.")
          ? lookup(
              {
                "local.bottom.text": "Цвет текста и иконок|Text and icon color",
                "local.bottom.bg":
                  "Цвет фона кнопки меню|Menu button background",
                "local.bottom.hover":
                  "Цвет кнопки меню при наведении|Menu button hover color",
              },
              key,
            ) ||
              (key.startsWith("local.region") && key.endsWith(".accent")
                ? "Акцент области|Region accent"
                : localLabels[required(key.split(".").pop())])
          : key.endsWith(".button")
            ? "Фон|Background"
            : labels[key] || labels[required(key.split(".").pop())],
      );
    const local = key.startsWith("local."),
      prop = required(key.split(".").pop());
    box.dataset.key = key;
    if (s.type !== "range" && key !== "area")
      box.append(el("span", "ap-label", label));
    const commit = (x: string | number, live = false) => change(key, x, live);
    if (s.type === "color") {
      const hex = canonical(v),
        p = el("input", "ap-swatch"),
        field = el("input", "modal-input ap-code"),
        alpha = el("input"),
        out = el("output");
      p.type = "color";
      p.value = hex.slice(0, 7);
      p.setAttribute("aria-label", label);
      field.value = hex;
      field.spellcheck = false;
      field.setAttribute("aria-label", "HEX / RGB / RGBA");
      alpha.type = "range";
      alpha.min = "0";
      alpha.max = "100";
      alpha.valueAsNumber = Math.round(
        (parseInt(hex.slice(7), 16) * 100) / 255,
      );
      alpha.setAttribute("aria-label", l("Непрозрачность|Opacity"));
      const opacity = el("label", "ap-slider", l("Непрозрачность|Opacity"));
      out.textContent = alpha.value + "%";
      opacity.append(alpha, out);
      function update(live: boolean) {
        const color =
          p.value +
          (alpha.valueAsNumber ===
          Math.round((parseInt(hex.slice(7), 16) * 100) / 255)
            ? hex.slice(7)
            : Math.round((alpha.valueAsNumber * 255) / 100)
                .toString(16)
                .padStart(2, "0"));
        field.value = color;
        out.textContent = alpha.value + "%";
        if (color !== hex || own(draft.values, key) || hasGradient)
          commit(color, live);
      }
      p.oninput = alpha.oninput = () => update(true);
      p.onchange = alpha.onchange = () => update(false);
      field.oninput = () => field.setCustomValidity("");
      field.onchange = () => {
        try {
          const color = canonical(field.value);
          if (color !== hex || trigger.style.backgroundImage) commit(color);
          render();
        } catch (e) {
          field.setCustomValidity(errorMessage(e));
          field.reportValidity();
        }
      };
      field.onkeydown = (e) => {
        if (e.key === "Enter") field.blur();
      };
      const line = el("div", "ap-colors");
      const trigger = el("button", "ap-color-trigger");
      trigger.type = "button";
      trigger.style.setProperty("background-color", hex, "important");
      trigger.setAttribute("aria-label", label);
      const picker = el("div", "ap-color-popup");
      picker.popover = "auto";
      picker.append(p, field);
      trigger.popoverTargetElement = picker;
      line.append(trigger, picker);
      box.append(line);
      picker.append(opacity);
      const sample =
        local &&
        !own(draft.values, key) &&
        ["indicator", "bg"].includes(prop) &&
        studio?.body.querySelector(
          parts[key.split(".")[1]].overrides[prop] ||
            parts[key.split(".")[1]].selector,
        );
      const gradient = sample && getComputedStyle(sample).backgroundImage;
      const hasGradient = Boolean(gradient && gradient.includes("gradient("));
      if (hasGradient && gradient) {
        trigger.style.backgroundImage = gradient;
        line.prepend(
          el("small", "ap-inherit", l("Градиент из темы|Theme gradient")),
        );
      }
      const position = () => {
        if (!picker.matches(":popover-open")) return;
        const r = trigger.getBoundingClientRect(),
          w = picker.offsetWidth,
          h = picker.offsetHeight;
        picker.style.left =
          Math.max(6, Math.min(innerWidth - w - 6, r.right - w)) + "px";
        picker.style.top =
          Math.max(
            6,
            Math.min(
              innerHeight - h - 6,
              r.bottom + 6 + h <= innerHeight ? r.bottom + 6 : r.top - h - 6,
            ),
          ) + "px";
      };
      picker.addEventListener("toggle", () => {
        if (picker.matches(":popover-open")) {
          position();
          window.addEventListener("scroll", position, true);
          window.addEventListener("resize", position);
        } else {
          window.removeEventListener("scroll", position, true);
          window.removeEventListener("resize", position);
        }
      });
      const sync = () => {
        trigger.style.backgroundImage = "none";
        trigger.style.setProperty("background-color", field.value, "important");
      };
      p.addEventListener("input", sync);
      alpha.addEventListener("input", sync);
    } else if (s.type === "range") {
      /* every slider reads in %; pixel parameters are shown as a share of their own range (the stored value stays in px) */
      const pxProps = [
        "radius",
        "width",
        "glowBlur",
        "shadowBlur",
        "shadowX",
        "shadowY",
        "blur",
      ];
      const show = (x: number) =>
        prop === "angle"
          ? x + "°"
          : (pxProps.includes(prop) && s.max
              ? Math.round((x / s.max) * 100)
              : x) + "%";
      const title = label.replace(/,\s*(?:px|%|°)\s*$/, "");
      // Preserve pixel values in existing profiles while exposing 101 blur positions.
      const blurMax = isBackdropBlur(s) ? required(s.max) : 0;
      const initial = blurMax ? Math.round((Number(v) * 100) / blurMax) : Number(v);
      const slider = el("input"),
        amount = el("output", "", show(initial));
      slider.type = "range";
      slider.min = String(s.min);
      slider.max = blurMax ? "100" : String(s.max);
      slider.step = "1";
      slider.value = String(initial);
      const read = () => {
        const percent = slider.valueAsNumber;
        if (!blurMax) return percent;
        return percent === initial ? Number(v) : (percent * blurMax) / 100;
      };
      slider.setAttribute("aria-label", title);
      const line = el("label", "ap-slider", title);
      line.append(slider, amount);
      box.append(line);
      slider.oninput = () => {
        amount.value = show(+slider.value);
        commit(read(), true);
      };
      slider.onchange = () => commit(read());
    } else if (key === "area") {
      const row = el("div", "ap-areas");
      for (const [id, title] of [
        ["main", "Основная область|Workspace"],
        ["window", "Всё приложение|Entire window"],
      ]) {
        const btn = button(
          title,
          () => {
            commit(id);
            render();
          },
          "set-button ap-area",
        );
        btn.dataset.area = id;
        btn.setAttribute("aria-pressed", String(id === v));
        btn.prepend(landscape(id));
        row.append(btn);
      }
      box.append(row);
    } else if (key === "shadowMode" || key === "glowMode" || key === "frost") {
      const wrap = el("label", "switch"),
        input = el("input");
      input.type = "checkbox";
      input.checked = v === "on";
      input.setAttribute("aria-label", label);
      input.onchange = async () => {
        if (key === "frost" && input.checked) {
          const exceptions = Object.keys(draft.values).filter((k) =>
            /^(local\.(?!region)|part\.).*\.(bg|button|line|glass|hover|active)$/.test(
              k,
            ),
          );
          if (exceptions.length) {
            const all = await uiConfirm({
              title: l("Индивидуальное оформление|Individual appearance"),
              message: l(
                "Применить стекло также к ранее настроенным элементам?|Apply glass to previously customized elements too?",
              ),
              confirmText: l("Применить ко всем|Apply to all"),
              cancelText: l("Оставить исключения|Keep exceptions"),
            });
            remember();
            for (const k of exceptions) {
              if (all) draft.values["mask." + k] = "on";
              else delete draft.values["mask." + k];
            }
            draft.values.frost = "on";
            paint();
            persist();
            render();
            return;
          }
        }
        commit(input.checked ? "on" : "off");
        render();
      };
      wrap.append(input, el("span"));
      box.append(wrap);
    } else {
      const options =
        key === "fit"
          ? [
              ["cover", l("Заполнить|Cover")],
              ["contain", l("Вместить|Contain")],
              ["fill", l("Растянуть|Stretch")],
              ["none", l("Исходный размер|Actual size")],
            ]
          : [
              ["on", l("Включено|On")],
              ["off", l("Выключено|Off")],
            ];
      select(box, options, String(v), (x) => commit(x), label);
    }
    if (local) {
      const note = el("small", "ap-inherit");
      const updateNote = () => {
        note.replaceChildren();
        if (own(draft.values, key)) {
          note.append(
            button("Сбросить|Reset", () => {
              change(key, undefined);
              paint();
              render();
            }),
          );
        } else
          note.textContent = l(
            ["line", "text", "radius", "accent"].includes(prop)
              ? "Из общего стиля|Inherited from general style"
              : "Из темы|From theme",
          );
      };
      updateNote();
      box.addEventListener("change", updateNote);
      box.append(note);
    }
    for (const range of box.querySelectorAll<HTMLInputElement>(
      "input[type=range]",
    )) {
      const fill = () =>
        range.style.setProperty(
          "--fill",
          "calc(7px + (100% - 14px) * " +
            (range.valueAsNumber - Number(range.min)) /
              (Number(range.max) - Number(range.min)) +
            ")",
        );
      fill();
      range.addEventListener("input", fill);
    }
    parent.append(box);
  }
  function block(title: string, keys: string[], types: string[] = []) {
    const body = section(title),
      id = picked[title] || types[0];
    if (types.length > 1)
      select(
        body,
        types.map((k) => [k, l(targets[k][0])]),
        id,
        (k) => {
          picked[title] = k;
          render();
        },
        title,
      );
    const settings = keys.map((k) =>
      id && k !== "focus" ? "part." + id + "." + k : k,
    );
    const grid = el("div", "ap-controls");
    body.append(grid);
    for (const key of settings) editBox(grid, key);
    if (keys.includes("frost") && value("frost") === "off")
      for (const row of Array.from(grid.children).slice(1))
        (row as HTMLElement).inert = true;
    if (keys.includes("glowMode") && value("glowMode") === "off")
      for (const row of Array.from(grid.children).slice(1))
        (row as HTMLElement).inert = true;
    if (keys.includes("glowX")) {
      const position = el("fieldset", "ap-position");
      position.append(el("legend", "", l("Положение свечения|Glow position")));
      position.append(...Array.from(grid.children).slice(-2));
      grid.append(position);
    }
    actions(
      body,
      button("Сбросить блок|Reset block", () => resetCategory(settings)),
    );
  }
  function resetValues(keys: string[], clearImage = false) {
    if (!keys.some((k) => own(draft.values, k)) && !(clearImage && draft.image))
      return;
    remember();
    if (clearImage) draft.image = null;
    for (const k of keys) {
      delete draft.values[k];
      delete draft.values["mask." + k];
    }
    paint();
    persist();
    render();
  }
  async function resetCategory(keys: string[], clearImage = false) {
    if (await approve("Сбросить раздел?|Reset section?"))
      resetValues(keys, clearImage);
  }
  function historyStep(back: boolean) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    if (!from.length || (back && !hasUnsavedChanges())) return;
    to.push(copy(draft));
    draft = required(from.pop());
    pendingEdit = null;
    paint();
    persist();
    render();
  }
  function swatch(theme: Theme) {
    const v = { ...presets[theme.base], ...theme.values },
      light = theme.base === "light";
    const node = el("span", "ap-preview");
    node.setAttribute("aria-hidden", "true");
    const swatchColor = (key: string) => {
      const initial = schema[key].initial;
      return String(
        v[key] || (Array.isArray(initial) ? initial[Number(light)] : initial),
      );
    };
    node.style.background = swatchColor("bg");
    for (const key of ["panel", "card", "accent"]) {
      const chip = el("i");
      chip.style.background = swatchColor(key);
      node.append(chip);
    }
    return node;
  }
  async function askName(initial: string) {
    const input = await uiPrompt({
      title: l("Название профиля|Profile name"),
      value: initial,
      confirmText: l("Сохранить|Save"),
    });
    if (!input) return null;
    if (input.length > 80)
      throw Error(
        l("Название должно быть короче 81 символа|Use up to 80 characters"),
      );
    return input;
  }
  function addProfile(name: string, theme: Theme) {
    const p = { id: crypto.randomUUID(), name, theme: copy(theme) };
    profiles.push(p);
    switchTo(theme, p.id);
  }
  async function createProfile() {
    const name = await askName(
      (profiles.find((p) => p.id === selected)?.name || names[draft.base]) +
        " · " +
        l("Копия|Copy"),
    );
    if (!name) return false;
    return saveProfile({ id: crypto.randomUUID(), name, theme: copy(draft) }, true);
  }
  async function saveProfile(profile: Profile, create = false) {
    if (!(await persist(profile, create))) return false;
    if (selected === profile.id) {
      undo = hasUnsavedChanges() ? [copy(profile.theme)] : [];
      redo = [];
      render();
    }
    return selected === profile.id && !hasUnsavedChanges();
  }
  async function save() {
    const p = profiles.find((p) => p.id === selected);
    return p ? saveProfile({ ...p, theme: copy(draft) }) : createProfile();
  }
  let confirming = false;
  async function confirmLeave(closing: boolean) {
    if (confirming) return false;
    if (!hasUnsavedChanges()) return true;
    confirming = true;
    try {
      const result = await uiConfirm({
        title: l("Изменения темы не сохранены|Unsaved theme changes"),
        message: l(closing
          ? "Сохранить изменения в профиль перед выходом?|Save changes to the profile before closing?"
          : "Сохранить изменения в профиль перед переходом в другой раздел?|Save changes to the profile before leaving settings?"),
        confirmText: l("Сохранить|Save"),
        skipText: l("Оставить черновик|Keep draft"),
      });
      if (result === "skip") return await persist();
      return result === true && (await save());
    } catch (error) {
      inform(error);
      return false;
    } finally {
      confirming = false;
    }
  }
  async function removeProfile(p: Profile) {
    if (
      !(await uiConfirm({
        title: l("Удалить профиль?|Delete profile?"),
        message: p.name,
        confirmText: l("Удалить|Delete"),
        danger: true,
      }))
    )
      return;
    profiles = profiles.filter((x) => x.id !== p.id);
    switchTo(fresh(draft.base), null);
  }
  function filePicker(
    parent: HTMLElement,
    accept: string,
    label: string,
    callback: (f: File) => void,
  ) {
    const file = el("input");
    file.type = "file";
    file.hidden = true;
    file.accept = accept;
    parent.append(file);
    file.onchange = async () => {
      const f = file.files?.[0];
      file.value = "";
      if (f)
        try {
          await callback(f);
        } catch (err) {
          inform(err);
        }
    };
    return button(label, () => file.click());
  }
  async function validImage(uri: unknown) {
    if (
      typeof uri !== "string" ||
      uri.length > 24 * 1024 ** 2 ||
      !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(uri)
    )
      throw Error(
        l(
          "Нужен файл PNG, JPEG или WebP до 18 МБ|Choose a PNG, JPEG or WebP up to 18 MB",
        ),
      );
    const img = new Image();
    img.src = uri;
    await img.decode();
    return api().store_wallpaper(uri);
  }
  function readURI(file: File) {
    return new Promise<string>((ok, fail) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === "string"
          ? ok(reader.result)
          : fail(new Error("Invalid data URI"));
      reader.onerror = () => fail(reader.error);
      reader.readAsDataURL(file);
    });
  }
  async function importProfile(f: File) {
    if (f.size > 26 * 1024 ** 2)
      throw Error(l("Файл оформления слишком большой|Theme file is too large"));
    const data: unknown = JSON.parse(await f.text());
    if (
      !dict(data) ||
      data.format !== "kernel-appearance" ||
      typeof data.version !== "number" ||
      ![0, 1].includes(data.version) ||
      typeof data.name !== "string" ||
      !data.name.trim() ||
      data.name.length > 80
    )
      throw Error(l("Неизвестный формат оформления|Unknown theme format"));
    const t = validate(
      data.version === 0
        ? { base: data.base, values: data.values, image: null }
        : data.theme,
    );
    if (t.image && !data.wallpaper)
      throw Error(l("В файле отсутствует фон|Wallpaper missing from file"));
    if (data.wallpaper != null) {
      const id = await validImage(data.wallpaper);
      if (t.image && t.image !== id)
        throw Error(l("Изображение повреждено|Wallpaper mismatch"));
      t.image = id;
    }
    if (
      !same(draft, saved()) &&
      !(await approve(
        "Открыть импортированный профиль?|Open imported profile?",
      ))
    )
      return;
    addProfile(data.name.trim(), t);
  }
  async function exportProfile() {
    const theme = copy(draft),
      name = profiles.find((p) => p.id === selected)?.name || names[theme.base];
    const wallpaper = theme.image
      ? await api().load_wallpaper(theme.image)
      : null;
    await api().export_appearance({
      format: "kernel-appearance",
      version: 1,
      name,
      theme,
      wallpaper,
    });
  }
  function render() {
    if (!mounted) return;
    studioObserver?.disconnect();
    studioObserver = null;
    studio = null;
    panel.replaceChildren();
    if (page === "home") {
      panel.append(el("h2", "ap-heading", l("Кастомизация|Customization")));
      const header = el("section", "set-section"),
        title = el("h2", "", l("Темы оформления|Appearance themes")),
        head = el("div", "set-group ap-group");
      head.append(title);
      header.append(head);
      panel.append(header);
      const grid = el("div", "ap-presets");
      for (const base of Object.keys(presets)) {
        const b = button(
          names[base],
          () => choose(base),
          "set-button ap-preset",
        );
        b.prepend(swatch(fresh(base)));
        b.setAttribute(
          "aria-pressed",
          String(draft.base === base && !selected),
        );
        grid.append(b);
      }
      head.append(grid);
      const profilesLink = button(
        "Мои профили|My profiles",
        () => navigate("profiles"),
        "ap-profiles-link",
      );
      const arrow = el("span", "ap-arrow", "›");
      arrow.setAttribute("aria-hidden", "true");
      profilesLink.append(arrow);
      head.append(profilesLink);

      panel.append(
        el(
          "h3",
          "ap-subheading",
          l("Настройка оформления|Customize appearance"),
        ),
      );
      for (const [id, [name, description]] of [
        "general",
        "wallpaper",
        "glass",
        "sidebar",
        "top",
        "chat",
        "settings",
        "menus",
      ].map((id) => [id, routes[id]] as const)) {
        const link = button("", () => navigate(id), "set-group ap-route");
        link.dataset.route = id;
        const copy = el("span", "ap-route-copy");
        copy.append(el("strong", "", l(name)), el("small", "", l(description)));
        const graphic = el("span", "ap-route-icon");
        const symbol = lookup(
          {
            general: "palette",
            wallpaper: "image",
            glass: "layers",
            sidebar: "panel-left",
            top: "panel-top",
            chat: "messages-square",
            settings: "sliders-horizontal",
            menus: "panels-top-left",
          },
          id,
        );
        graphic.innerHTML =
          '<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#' +
          symbol +
          '"/></svg>';
        link.append(graphic, copy, el("span", "ap-arrow", "›"));
        panel.append(link);
      }
      const files = el("div", "ap-footer");
      panel.append(files);
      actions(
        files,
        filePicker(
          files,
          "application/json,.json",
          "Импорт|Import",
          importProfile,
        ),
        button("Экспорт|Export", exportProfile),
        button("Сброс|Reset", () => navigate("reset")),
      );
    } else {
      const title =
        routes[page]?.[0] ||
        (page === "profiles"
          ? "Мои профили|My profiles"
          : "Восстановление|Recovery");
      const back = button("‹  " + l(title), () => navigate("home"), "ap-back");
      back.setAttribute("aria-label", l("Назад|Back") + " · " + l(title));
      panel.append(back);
      if (page === "profiles") {
        const library = section("Мои профили|My profiles");
        for (const p of profiles) {
          const b = button(
            p.name,
            async () => {
              if (
                p.id !== selected &&
                (same(draft, saved()) ||
                  (await approve("Сменить профиль?|Switch profile?")))
              )
                switchTo(p.theme, p.id);
            },
            "set-button ap-preset",
          );
          b.prepend(swatch(p.theme));
          b.setAttribute("aria-pressed", String(p.id === selected));
          library.append(b);
        }
        const selectedProfile = profiles.find((p) => p.id === selected);
        const ops = [
          button(
            selectedProfile
              ? "Дублировать|Duplicate"
              : "Создать профиль|Create profile",
            createProfile,
          ),
        ];
        if (selectedProfile)
          ops.push(
            button("Переименовать|Rename", async () => {
              const name = await askName(selectedProfile.name);
              if (name) {
                selectedProfile.name = name;
                persist();
                render();
              }
            }),
            button("Удалить|Delete", () => removeProfile(selectedProfile)),
          );
        actions(library, ...ops);
      } else if (page === "reset") {
        const files = section("Восстановление оформления|Restore appearance");
        actions(
          files,
          button("К сохранённому|Revert to saved", async () => {
            if (
              await approve(
                "Вернуться к сохранённому оформлению?|Restore saved appearance?",
              )
            ) {
              remember();
              draft = copy(saved());
              paint();
              persist();
              render();
            }
          }),
          button("К исходному пресету|Restore preset", async () => {
            if (await approve("Восстановить пресет?|Restore preset?")) {
              remember();
              draft = fresh(draft.base);
              paint();
              persist();
              render();
            }
          }),
          button("Стандартное оформление|Default appearance", () =>
            choose("dark"),
          ),
        );
        files.append(
          el(
            "p",
            "set-note",
            l(
              "Ctrl + Alt + Shift + 0 включает стандартную тему. Сохранённые профили остаются в библиотеке.|Ctrl + Alt + Shift + 0 restores the default theme. Saved profiles stay in your library.",
            ),
          ),
        );
      } else if (page === "wallpaper") {
        renderWallpaper();
      } else if (page === "glass") {
        const body = section("Предпросмотр|Preview");
        body.append(el("div", "ap-wall-sample ap-glass-demo"));
        syncWallpaperPreview();
        block("Стеклянный эффект|Glass effect", [
          "frost",
          "surfaceAlpha",
          "buttonAlpha",
          "fieldAlpha",
          "frostBlur",
          "panelBorderAlpha",
          "buttonBorderAlpha",
          "hoverAlpha",
        ]);
      } else if (page === "general") {
        makePreview(section("Предпросмотр|Preview"));
        block("Общий стиль|General style", [
          "accent",
          "text",
          "muted",
          "line",
          "radius",
        ]);
      } else {
        objectEditor();
      }
    }
    toolbar();
    status();
  }
  function restore(data: unknown, legacy: string) {
    if (ready) return;
    draft = fresh(legacy === "light" ? "light" : "dark");
    if (data != null)
      try {
        if (!dict(data) || data.version !== 1 || !Array.isArray(data.profiles))
          throw Error();
        for (const p of data.profiles)
          try {
            if (
              !dict(p) ||
              typeof p.id !== "string" ||
              typeof p.name !== "string" ||
              !p.name.trim() ||
              p.name.length > 80
            )
              throw Error();
            profiles.push({ id: p.id, name: p.name, theme: validate(p.theme) });
          } catch {
            backupOriginal = true;
          }
        const current = validate(data.draft);
        draft = current;
        selected =
          typeof data.selected === "string" &&
          profiles.some((p) => p.id === data.selected)
            ? data.selected
            : null;
        if (backupOriginal)
          toast(
            l(
              "Часть профилей повреждена. Исходная библиотека будет сохранена отдельно.|Some profiles are damaged. The original library will be backed up.",
            ),
          );
      } catch {
        backupOriginal = true;
        toast(
          l(
            "Не удалось прочитать оформление. Включена стандартная тема.|Could not read appearance. Default theme loaded.",
          ),
        );
      }
    ready = true;
    if (hasUnsavedChanges()) undo.push(copy(saved()));
    paint();
    render();
  }
  document.addEventListener("keydown", (event) => {
    if (
      event.ctrlKey &&
      event.altKey &&
      event.shiftKey &&
      event.code === "Digit0" &&
      ready
    ) {
      event.preventDefault();
      if (!same(draft, saved()))
        profiles.push({
          id: crypto.randomUUID(),
          name: l("Перед восстановлением|Before recovery"),
          theme: copy(draft),
        });
      switchTo(fresh(), null);
    }
  });
  return {
    restore,
    choose,
    hasUnsavedChanges,
    confirmLeave,
    location: () => ({ section: page, stage: chatStage }),
    open(target?: { section: string; stage: string }) {
      if (mounted && (!target || (target.section === page && target.stage === chatStage))) return;
      if (target) {
        page = target.section;
        chatStage = target.stage;
      }
      mounted = true;
      render();
    },
    languageChanged() {
      render();
    },
  };
}
