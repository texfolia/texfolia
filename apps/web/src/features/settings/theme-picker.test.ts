import { expect, test } from "bun:test";

import { partAttrs } from "@ui-sdk/core/testing";

import { themePicker } from "./theme-picker";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

test("previewing a theme leaves the chosen one until it's chosen", () => {
  const previews: (string | null)[] = [];
  const values: string[] = [];
  const instance = themePicker({
    id: "themes",
    defaultValue: "system",
    onPreviewChange: (preview) => previews.push(preview),
    onValueChange: (value) => values.push(value),
  });
  try {
    expect(instance.api.preview.show("dracula")).toBe(true);
    expect(instance.get()).toMatchObject({
      value: "system",
      preview: "dracula",
    });
    expect(
      partAttrs(instance.part("option", { value: "dracula" })),
    ).toMatchObject({ "aria-checked": "false", "data-previewing": "" });

    instance.api.preview.clear();

    expect(instance.get().preview).toBe(null);

    instance.api.preview.show("nord");

    expect(instance.api.preview.choose()).toBe(true);
    expect(instance.get()).toMatchObject({ value: "nord", preview: null });
    expect(previews).toEqual(["dracula", null, "nord", null]);
    expect(values).toEqual(["nord"]);
  } finally {
    instance.destroy();
  }
});

test("the chosen theme previews as nothing", () => {
  const instance = themePicker({ id: "themes", defaultValue: "nord" });
  try {
    expect(instance.api.preview.show("nord")).toBe(false);
    expect(instance.get().preview).toBe(null);
    expect(
      partAttrs(instance.part("option", { value: "nord" })),
    ).toMatchObject({ role: "radio", "aria-checked": "true", tabindex: "0" });
  } finally {
    instance.destroy();
  }
});

test("a controlled value only changes through its owner", () => {
  const values: string[] = [];
  const instance = themePicker({
    id: "themes",
    value: "system",
    onValueChange: (value) => values.push(value),
  });
  try {
    instance.api.setValue("nord");

    expect(values).toEqual(["nord"]);
    expect(instance.get().value).toBe("system");
  } finally {
    instance.destroy();
  }
});
