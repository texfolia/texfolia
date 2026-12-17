import { createSignal, onSettled } from "solid-js";

export interface SequenceBeat<S extends string> {
  readonly state: S;
  readonly delayMs: number;
}

export interface MiniatureSequenceOptions<S extends string> {
  readonly initial: S;
  readonly final: S;
  readonly beats: readonly SequenceBeat<S>[];
  readonly immediate?: boolean;
  readonly threshold?: number;
}

export interface MiniatureSequence<S extends string> {
  readonly state: () => S;
  readonly playing: () => boolean;
  readonly completed: () => boolean;
  readonly reducedMotion: () => boolean;
  readonly bind: (element: HTMLElement | undefined) => void;
  readonly replay: () => void;
  readonly jumpTo: (state: S) => void;
}

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function")
    return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function createMiniatureSequence<S extends string>(
  options: MiniatureSequenceOptions<S>,
): MiniatureSequence<S> {
  const [rawState, setRawState] = createSignal<string>(options.initial);
  const state = () => rawState() as S;
  const setState = (next: S) => setRawState(() => next);
  const [playing, setPlaying] = createSignal(false);
  const [completed, setCompleted] = createSignal(false);
  const [reducedMotion, setReducedMotion] = createSignal(false);

  let container: HTMLElement | undefined;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let startedOnce = false;
  let disposed = false;

  function clearTimers() {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  }

  function runSequence(fromBeginning: boolean) {
    clearTimers();
    if (disposed) return;

    if (prefersReducedMotion()) {
      setReducedMotion(true);
      setPlaying(false);
      setState(options.final);
      setCompleted(true);
      return;
    }

    if (fromBeginning) {
      setState(options.initial);
      setCompleted(false);
    }

    setPlaying(true);
    let elapsed = 0;

    options.beats.forEach((beat, index) => {
      elapsed += beat.delayMs;
      const isLast = index === options.beats.length - 1;
      const timer = setTimeout(() => {
        if (disposed) return;
        setState(beat.state);
        if (isLast) {
          setPlaying(false);
          setCompleted(true);
        }
      }, elapsed);
      timers.push(timer);
    });
  }

  function replay() {
    startedOnce = true;
    runSequence(true);
  }

  function jumpTo(next: S) {
    clearTimers();
    startedOnce = true;
    setPlaying(false);
    setState(next);
    setCompleted(next === options.final);
  }

  onSettled(() => {
    disposed = false;

    const mediaQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : undefined;

    if (mediaQuery?.matches) {
      setReducedMotion(true);
      setState(options.final);
      setCompleted(true);
      return () => {
        disposed = true;
        clearTimers();
      };
    }

    const onMediaChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
      if (event.matches) {
        clearTimers();
        setPlaying(false);
        setState(options.final);
        setCompleted(true);
      }
    };
    mediaQuery?.addEventListener?.("change", onMediaChange);

    const startIfReady = () => {
      if (startedOnce || disposed) return;
      if (typeof document !== "undefined" && document.hidden) return;
      startedOnce = true;
      runSequence(false);
    };

    const onVisibility = () => {
      if (!document.hidden && !startedOnce && options.immediate) startIfReady();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }

    let observer: IntersectionObserver | undefined;
    if (
      options.immediate ||
      typeof IntersectionObserver === "undefined" ||
      !container
    ) {
      startIfReady();
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer?.disconnect();
          startIfReady();
        },
        { threshold: options.threshold ?? 0.35 },
      );
      observer.observe(container);
    }

    return () => {
      disposed = true;
      clearTimers();
      observer?.disconnect();
      mediaQuery?.removeEventListener?.("change", onMediaChange);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  });

  return {
    state,
    playing,
    completed,
    reducedMotion,
    bind: (element) => {
      container = element;
    },
    replay,
    jumpTo,
  };
}
