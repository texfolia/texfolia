import { LogoMark } from "./icons/logo-mark.tsx";

/**
 * Stands in for a page of the app until all of it can show at once, so that
 * nothing on it moves while it loads.
 */
export function LoadingScreen() {
  return (
    <div
      role="status"
      className="grid h-dvh max-h-full flex-1 place-items-center"
    >
      <LogoMark className="size-10 animate-pulse motion-reduce:animate-none" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
