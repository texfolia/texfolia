import { afterEach, expect, test } from "bun:test";

import { createAgent } from "@ui-sdk/solid/agent";

import type { VariantId } from "~/lib/editor/themes/catalog";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import { defaultSettings, type Settings } from "~/lib/settings/settings.schema";

import { render } from "../../../test/solid-dom";

const { ThemeProvider } = await import("~/providers/theme-provider");
const { SettingsWorkspace } = await import("./settings-workspace");

function memoryStore(
  initial: Settings = defaultSettings,
): AccountSettingsStore {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    isLoaded: () => true,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async save(next) {
      current = next;
      for (const listener of listeners) listener();
    },
    async refresh() {},
  };
}

const agent = createAgent();
let dispose: (() => void) | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

test("an agent can find every control on Appearance and change themes and editor settings", async () => {
  const store = memoryStore();
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(
    () =>
      ThemeProvider({
        store,
        get children() {
          return SettingsWorkspace({});
        },
      }),
    host,
  );

  const components = agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== "more" &&
        entry.component !== "closed",
    );

  for (const entry of components) {
    expect(
      entry.label,
      `${entry.component} ${entry.ref} has no name`,
    ).toBeTruthy();
  }

  const labels = components.map((entry) => entry.label);
  for (const label of [
    "Color scheme",
    "Light theme",
    "Dark theme",
    "Search settings",
  ]) {
    expect(labels, `${label} is missing from snapshot`).toContain(label);
  }

  const first = await agent.act({
    steps: [{ ref: "Color scheme", action: "setValue", args: ["Dark"] }],
  });

  expect(first.ok, first.error?.message).toBe(true);
  expect(store.get().appearance.scheme).toBe("dark");
  expect(document.documentElement.dataset.colorScheme).toBe("dark");

  const pickDracula = await agent.act({
    steps: [{ ref: "Dark theme", action: "setValue", args: ["Dracula"] }],
  });

  expect(pickDracula.ok, pickDracula.error?.message).toBe(true);
  expect(store.get().appearance.dark).toBe("dracula/dark" as VariantId);

  const pickMocha = await agent.act({
    steps: [
      { ref: "Dark theme", action: "setValue", args: ["Catppuccin Mocha"] },
    ],
  });

  expect(pickMocha.ok, pickMocha.error?.message).toBe(true);
  expect(store.get().appearance.dark).toBe("catppuccin/mocha" as VariantId);

  const system = await agent.act({
    steps: [{ ref: "Color scheme", action: "setValue", args: ["System"] }],
  });

  expect(system.ok, system.error?.message).toBe(true);
  expect(document.documentElement.dataset.colorScheme).toBe("system");

  const section = await agent.act({
    steps: [{ ref: "User settings", action: "select", args: ["Editor"] }],
  });

  expect(section.ok, section.error?.message).toBe(true);

  const switches = await agent.act({
    steps: [
      { ref: "Font size", action: "setValue", args: [16] },
      { ref: "Wrap long lines", action: "toggle" },
      { ref: "Inline equation preview", action: "toggle" },
    ],
  });

  expect(switches.ok, switches.error?.message).toBe(true);
  expect(store.get().editor.wrapLines).toBe(false);
  expect(store.get().editor.equationPreview).toBe(false);
});
