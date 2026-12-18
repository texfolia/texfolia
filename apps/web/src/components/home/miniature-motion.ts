import { createSignal, onSettled } from "solid-js";

export function createMiniatureSequence<S extends string>(
  initial: S,
  beats: readonly [delayMs: number, state: S][],
) {
  const [state, setState] = createSignal<S>(() => initial);
  const final = beats.at(-1)?.[1] ?? initial;
  let element: HTMLElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;

  function jumpTo(next: S) {
    started = true;
    clearTimeout(timer);
    setState(() => next);
  }

  function replay() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      jumpTo(final);
      return;
    }
    jumpTo(initial);
    function advance(index: number) {
      const beat = beats[index];
      if (!beat) return;
      timer = setTimeout(() => {
        setState(() => beat[1]);
        advance(index + 1);
      }, beat[0]);
    }
    advance(0);
  }

  onSettled(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let observer: IntersectionObserver | undefined;
    let visible = !element || typeof IntersectionObserver === "undefined";
    function start() {
      if (media.matches) jumpTo(final);
      if (started || !visible || document.hidden) return;
      observer?.disconnect();
      replay();
    }
    if (element && !visible) {
      observer = new IntersectionObserver(
        (entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
          start();
        },
        { threshold: 0.35 },
      );
      observer.observe(element);
    }
    start();
    media.addEventListener("change", start);
    document.addEventListener("visibilitychange", start);
    return () => {
      clearTimeout(timer);
      observer?.disconnect();
      media.removeEventListener("change", start);
      document.removeEventListener("visibilitychange", start);
    };
  });

  return {
    state,
    replay,
    jumpTo,
    bind: (node: HTMLElement) => {
      element = node;
    },
  };
}
