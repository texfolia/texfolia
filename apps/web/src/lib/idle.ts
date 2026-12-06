/** The longest work waits for the browser to be idle. */
const idleTimeoutMs = 2000;

/**
 * Runs `callback` once the browser has nothing more pressing to do, or after
 * two seconds at most. Returns a function that cancels it.
 */
export function whenIdle(callback: () => void) {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(callback, { timeout: idleTimeoutMs });
    return () => cancelIdleCallback(id);
  }
  // Safari has no requestIdleCallback.
  const id = setTimeout(callback, 200);
  return () => clearTimeout(id);
}
