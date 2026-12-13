import { expect, test } from "bun:test";

import { checkServer } from "@ui-sdk/core/testing";

import { projectFilesSelection } from "./project-files-selection";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

test("project files selection reports lasso and clear changes", () => {
  const changes: Array<{ value: string[]; reason: string }> = [];
  const instance = projectFilesSelection({
    id: "test-project-files-selection",
    defaultValue: ["refs"],
    onValueChange: (value, details) =>
      changes.push({ value, reason: details.reason }),
  });
  try {
    instance.api.setValue(["main", "refs"]);

    expect(instance.get().value).toEqual(["main", "refs"]);

    expect(instance.api.clear()).toBe(true);

    expect(instance.get().value).toEqual([]);
    expect(instance.api.clear()).toBe(false);
    expect(changes).toEqual([
      { value: ["main", "refs"], reason: "lasso" },
      { value: [], reason: "outside-press" },
    ]);
  } finally {
    instance.destroy();
  }
});

test("project files selection renders on the server with the rectangle hidden", () => {
  const html = checkServer(
    projectFilesSelection,
    { defaultValue: [] },
    `<root><item value="main">main.tex</item><lasso></lasso></root>`,
  );

  expect(html).toContain('data-slot="project-files-selection"');
  expect(html).toContain('data-slot="project-files-selection-item"');
  expect(html).toContain('aria-hidden="true"');
});
