import { useEffect, useSyncExternalStore } from "react";

import { getSession } from "./auth.functions";

export type AppUser = NonNullable<
  Awaited<ReturnType<typeof getSession>>
>["user"];

/** How old the browser's copy may get before a navigation refreshes it. */
const refreshAfterMs = 30_000;

let cached: { user: AppUser | null; at: number } | undefined;
let pending: Promise<AppUser | null> | undefined;
let seeded = false;
// Bumped when the copy is dropped, so an answer already on its way is ignored.
let generation = 0;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function fetchClientSession(): Promise<AppUser | null> {
  const response = await fetch("/api/auth/get-session", {
    credentials: "same-origin",
  });
  if (!response.ok) return null;
  const session = await response.json<{ user?: AppUser } | null>();
  return session?.user ?? null;
}

function fetchUser() {
  if (pending) return pending;
  const started = generation;
  const request = fetchClientSession()
    .then((user) => {
      if (started === generation) {
        const changed = cached?.user !== user;
        cached = { user, at: Date.now() };
        if (changed) notify();
      }
      return user;
    })
    .finally(() => {
      if (pending === request) pending = undefined;
    });
  pending = request;
  return request;
}

/**
 * The signed-in user, for the root route. The server asks Better Auth every
 * time. The browser keeps the last answer: navigations use it at once and
 * refresh it in the background once it is older than 30 seconds, so they
 * never wait on a round trip. Server functions still check the session
 * themselves, so a stale copy only shows a page that then fails to load.
 */
export async function appSession(): Promise<AppUser | null> {
  if (typeof window === "undefined") return (await getSession())?.user ?? null;
  if (!cached) return fetchUser();
  if (Date.now() - cached.at > refreshAfterMs) void fetchUser().catch(() => {});
  return cached.user;
}

/**
 * React hook sharing the client session cache with `appSession()`. Returns
 * `null` during SSR and initial hydration, then populates the cache once so
 * navigating from a marketing page to `/projects` or `/project/$projectId`
 * skips a second session round trip.
 */
export function useAppSession(): AppUser | null {
  const user = useSyncExternalStore(
    subscribe,
    () => cached?.user ?? null,
    () => null,
  );
  useEffect(() => {
    void appSession().catch(() => {});
  }, []);
  return user;
}

/**
 * Starts the browser's copy from the user the server rendered the page for.
 * Only the first call counts: later root contexts came from this cache.
 */
export function seedAppSession(user: AppUser | null) {
  if (seeded || typeof window === "undefined") return;
  seeded = true;
  if (!cached) {
    cached = { user, at: Date.now() };
    notify();
  }
}

/** Drops the browser's copy, so the next navigation waits for a fresh one. */
export function forgetAppSession() {
  seeded = true;
  generation++;
  const hadUser = cached?.user !== null && cached !== undefined;
  cached = undefined;
  pending = undefined;
  if (hadUser) notify();
}
