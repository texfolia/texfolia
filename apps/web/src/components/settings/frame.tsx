import { For, type ParentProps } from "solid-js";

const pages = [
  { id: "preferences", label: "Preferences" },
  { id: "account", label: "Account" },
  { id: "billing", label: "Billing" },
  { id: "compile-keys", label: "Compile keys" },
  { id: "ai", label: "AI" },
  { id: "connections", label: "Connections" },
  { id: "usage", label: "Usage" },
  { id: "organizations", label: "Organizations" },
] as const;

export function SettingsFrame(
  props: ParentProps<{ page: (typeof pages)[number]["id"] }>,
) {
  return (
    <main class="mx-auto max-w-3xl px-6 py-12">
      <a class="text-sm underline" href="/projects">
        Projects
      </a>
      <nav
        class="border-border mt-4 mb-8 flex flex-wrap gap-4 border-b pb-3"
        aria-label="Settings"
      >
        <For each={pages}>
          {(page) => (
            <a
              class="underline"
              aria-current={props.page === page.id ? "page" : undefined}
              href={`/settings/${page.id}`}
            >
              {page.label}
            </a>
          )}
        </For>
      </nav>
      {props.children}
    </main>
  );
}
