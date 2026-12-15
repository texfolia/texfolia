import { useLocation } from "@solidjs/router";
import type { StartRequestEvent } from "@solidjs/vite-plugin";
import { getRequestEvent, useHead } from "@solidjs/web";
import type { APIEvent } from "filesystem-routing/api";
import { Show } from "solid-js";

import { openShareLink } from "~/features/sharing/open-share-http.server";

export async function GET(event: APIEvent) {
  const context = getRequestEvent()?.locals.web;
  const token = event.params?.token;
  if (!context || !token) return undefined;
  const opened = await openShareLink({
    request: event.request,
    token,
    context,
  });
  if (opened) return opened;
  // The page renders instead; keep the token out of caches and Referer headers.
  const { response } = event as unknown as StartRequestEvent;
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return undefined;
}

export default function Share() {
  const location = useLocation();
  useHead([
    { tag: "title", props: { children: "Shared project | Texfolia" } },
    { tag: "meta", props: { name: "robots", content: "noindex, nofollow" } },
    { tag: "meta", props: { name: "referrer", content: "no-referrer" } },
  ]);
  return (
    <main class="mx-auto max-w-lg px-6 py-12">
      <Show
        when={new URLSearchParams(location.search).get("full") === "true"}
        fallback={
          <>
            <h1 class="text-2xl font-semibold">This link no longer works</h1>
            <p class="text-muted-foreground mt-3">
              Ask the project owner to send a new link.
            </p>
          </>
        }
      >
        <h1 class="text-2xl font-semibold">
          The project has reached its sharing limit
        </h1>
        <p class="text-muted-foreground mt-3">
          Ask the project owner to free a collaborator spot.
        </p>
        <a class="mt-3 inline-block underline" href="?full=false">
          Try the link again
        </a>
      </Show>
    </main>
  );
}
