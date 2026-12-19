import { expect, test } from "bun:test";

import { createAgent } from "@ui-sdk/solid/agent";

import { render } from "../../../test/solid-dom";

const { Menu, MenuContent, MenuItem, MenuTrigger } =
  await import("./dropdown-menu");

test("shared menu parts expose their action and forward selection", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const selected: string[] = [];
  const dispose = render(
    () =>
      Menu({
        onAction: (value) => {
          selected.push(value);
        },
        get children() {
          return [
            MenuTrigger({ children: "Document actions" }),
            MenuContent({
              get children() {
                return MenuItem({ value: "rename", children: "Rename" });
              },
            }),
          ];
        },
      }),
    host,
  );

  try {
    const agent = createAgent();
    const trigger = host.querySelector<HTMLButtonElement>(
      '[data-slot="menu-trigger"]',
    );
    trigger?.click();
    await Promise.resolve();
    const result = await agent.act({
      steps: [{ ref: "Rename", action: "press" }],
    });

    expect(result.ok, result.error?.message).toBe(true);
    expect(selected).toEqual(["rename"]);
  } finally {
    dispose();
    host.remove();
  }
});
