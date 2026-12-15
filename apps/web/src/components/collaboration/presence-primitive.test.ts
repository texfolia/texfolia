import { expect, test } from "bun:test";

import { checkServer, partAttrs, partState } from "@ui-sdk/core/testing";

import { presence, type PresenceFollowReason } from "./presence-primitive";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const ada = { value: "ada", label: "Ada Lovelace" };
const alan = { value: "alan", label: "Alan Turing" };

test("follows one person at a time, and pressing them again stops", () => {
  const changes: [string | null, PresenceFollowReason][] = [];
  const instance = presence({
    id: "presence-toggle",
    people: [ada, alan],
    onValueChange: (value, details) => changes.push([value, details.reason]),
  });
  try {
    instance.api.toggle("ada");

    expect(instance.get().value).toBe("ada");
    expect(partAttrs(instance.part("person", { value: "ada" }))).toMatchObject({
      "aria-pressed": "true",
      "data-following": "",
    });
    expect(partState(instance.part("person", { value: "alan" }))).toEqual({
      following: false,
    });

    instance.api.toggle("alan");

    expect(instance.get().value).toBe("alan");

    instance.api.toggle("alan");

    expect(instance.get().value).toBeNull();
    expect(changes).toEqual([
      ["ada", "item-press"],
      ["alan", "item-press"],
      [null, "item-press"],
    ]);
  } finally {
    instance.destroy();
  }
});

test("an agent follows by name and is told who is here", () => {
  const instance = presence({ id: "presence-agent", people: [ada, alan] });
  try {
    instance.api.follow("ada lovelace");

    expect(instance.get().value).toBe("ada");
    expect(() => instance.api.follow("Grace")).toThrow(
      'No one named "Grace" is here. People: Ada Lovelace, Alan Turing.',
    );

    instance.api.unfollow();

    expect(instance.get().value).toBeNull();
  } finally {
    instance.destroy();
  }
});

test("following stops when the person leaves", () => {
  const reasons: PresenceFollowReason[] = [];
  const instance = presence({
    id: "presence-left",
    people: [ada, alan],
    defaultValue: "ada",
    onValueChange: (_value, details) => reasons.push(details.reason),
  });
  try {
    instance.setOptions({
      id: "presence-left",
      people: [alan],
      onValueChange: (_value, details) => reasons.push(details.reason),
    });

    expect(instance.get().value).toBeNull();
    expect(reasons).toEqual(["left"]);
  } finally {
    instance.destroy();
  }
});

test("renders on the server with one tab stop", () => {
  const html = checkServer(
    presence,
    { people: [ada, alan], defaultValue: "alan" },
    `<root><list aria-label="Collaborators"><person value="ada">AL</person><person value="alan">AT</person></list><scope></scope></root>`,
  );

  expect(html).toContain('role="group"');
  expect(html).toContain('aria-pressed="true"');
  expect(html.match(/tabindex="0"/g)?.length).toBe(1);
});
