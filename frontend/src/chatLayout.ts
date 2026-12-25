import { $ } from "./dom";
export function createChatLayout() {
  /* ---------- chat view layout ----------
   empty chat  -> greeting + input in the centre (class "is-empty" on #view-chat)
   chat started -> messages + the same input at the bottom
   The input is never recreated: only the class changes. When the layout flips while the chat is on screen,
   the centre composition and the input fade out (LAYOUT_FADE_OUT), the class is switched while they are invisible,
   then they fade in at the new place (LAYOUT_FADE_IN). Opacity only, so the move itself is never seen. 90 + 100 = ~190 ms. */
  const LAYOUT_FADE_OUT = 90,
    LAYOUT_FADE_IN = 100;
  let layoutToken = 0,
    layoutQueued = false,
    layoutAnimatable = false,
    layoutPending: boolean | null = null;
  /* Draft text and attachment chips belong to the input, so they are replaced at the moment the layout flips
   (while the input is invisible), never earlier. Only the newest job matters. */
  let composerSwap: (() => void) | null = null;
  function flushComposerSwap() {
    const job = composerSwap;
    composerSwap = null;
    if (job) job();
  }
  function deferComposerSwap(job: () => void) {
    composerSwap = job;
    syncChatLayout();
  }
  function syncChatLayout() {
    const view = $("view-chat");
    /* decided by the first call of the current task: if the chat tab is hidden right now (we come from History / Settings), no animation */
    if (!layoutQueued) {
      layoutQueued = true;
      layoutAnimatable =
        view.classList.contains("active") &&
        !document.body.classList.contains("booting");
      /* wait until the whole task has finished, so that several DOM changes in a row give one decision from the final state */
      queueMicrotask(() => {
        layoutQueued = false;
        applyChatLayout(!$("messages").children.length, layoutAnimatable);
      });
    }
  }
  function applyChatLayout(empty: boolean, animate: boolean) {
    const view = $("view-chat");
    const area = view.querySelector(".composer-area");
    if (!area) return;
    /* In glass mode the input must keep its own opacity: an element with opacity < 1 becomes a backdrop root, so the blur
     behind the glass disappears until the animation ends and the surface "pops in" after its buttons.
     Fade only what lies on the glass instead. */
    const glass = document.body.dataset.frost === "on";
    const parts = glass
      ? [
          $("welcome"),
          ...area.querySelectorAll(":scope>:not(.composer),.composer>*"),
        ]
      : [$("welcome"), area];
    if (layoutPending !== null && layoutPending === empty)
      return; /* the same flip is already on its way */
    const token = ++layoutToken;
    layoutPending = null;
    parts.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    const set = () => {
      view.classList.toggle("is-empty", empty);
      flushComposerSwap();
    };
    if (view.classList.contains("is-empty") === empty || !animate) {
      set();
      return;
    }
    layoutPending = empty;
    const out = parts.map((el) =>
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: LAYOUT_FADE_OUT,
        easing: "ease-out",
        fill: "forwards",
      }),
    );
    window.setTimeout(() => {
      if (token !== layoutToken) return;
      layoutPending = null;
      set();
      parts.forEach((el) =>
        el.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: LAYOUT_FADE_IN,
          easing: "ease-in",
        }),
      );
      out.forEach((a) => a.cancel());
    }, LAYOUT_FADE_OUT);
  }

  return { deferComposerSwap, flushComposerSwap, syncChatLayout };
}
