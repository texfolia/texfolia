import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Show } from "solid-js";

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
