import { describe, expect, test } from "bun:test";

import { createWorkspaceCommands } from "./commands";

describe("workspace commands", () => {
  test("run by their ID only while they are available", () => {
    let runs = 0;
    let isAvailable = false;
    const commands = createWorkspaceCommands([
      {
        id: "panel.outline",
        label: "Show Outline panel",
        group: "view",
        scope: "workspace",
        enabled: () => isAvailable,
        run: () => {
          runs += 1;
        },
      },
    ]);

    expect(commands.run("panel.outline")).toBe(false);
    isAvailable = true;
    expect(commands.run("panel.outline")).toBe(true);
    expect(commands.run("file.save")).toBe(false);
    expect(runs).toBe(1);
  });
});
