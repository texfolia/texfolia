import { expect, test } from "bun:test";

import { checkServer, partAttrs, partState } from "@ui-sdk/core/testing";

import { sidebar, type SidebarExpandedChangeReason } from "./sidebar-primitive";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const event = new Event("pointerenter");

test("a sidebar that doesn't collapse stays expanded", () => {
  const instance = sidebar({ id: "fixed" });
  try {
    instance.api.enter(event);
    instance.api.leave(event);
    instance.api.hold(false);

    expect(instance.get().expanded).toBe(true);
    expect(partAttrs(instance.part("root", {}))).toMatchObject({
      role: "navigation",
      "data-state": "expanded",
    });
    expect(partAttrs(instance.part("root", {}))["data-collapsed"]).toBe(
      undefined,
    );
  } finally {
    instance.destroy();
  }
});

test("a collapsible sidebar opens while the pointer is in it or it's held", () => {
  const reasons: SidebarExpandedChangeReason[] = [];
  const instance = sidebar({
    id: "collapsible",
    collapsible: true,
    onExpandedChange: (_expanded, details) => reasons.push(details.reason),
  });
  try {
    expect(instance.get().expanded).toBe(false);
    expect(partAttrs(instance.part("root", {}))).toMatchObject({
      "data-state": "collapsed",
      "data-collapsible": "",
      "data-collapsed": "",
    });
    expect(partAttrs(instance.part("label", {}))).toMatchObject({
      "data-collapsed": "",
    });

    instance.api.enter(event);

    expect(instance.get().expanded).toBe(true);

    instance.api.hold(true);
    instance.api.leave(event);

    expect(instance.get().expanded).toBe(true);

    instance.api.hold(false);

    expect(instance.get().expanded).toBe(false);
    expect(reasons).toEqual(["pointer-enter", "release"]);
  } finally {
    instance.destroy();
  }
});

test("a controlled sidebar asks before it opens", () => {
  const requested: boolean[] = [];
  const instance = sidebar({
    id: "controlled",
    collapsible: true,
    expanded: false,
    onExpandedChange: (expanded) => requested.push(expanded),
  });
  try {
    instance.api.enter(event);

    expect(requested).toEqual([true]);
    expect(instance.get().expanded).toBe(false);
  } finally {
    instance.destroy();
  }
});

test("links mark the current page, and groups are named by their label", () => {
  const instance = sidebar({ id: "nav" });
  try {
    const current = instance.part("link", { current: true });

    expect(partAttrs(current)).toMatchObject({
      "aria-current": "page",
      "data-current": "",
    });
    expect(partState(current)).toEqual({ current: true, collapsed: false });
    expect(partAttrs(instance.part("link", {}))["aria-current"]).toBe(
      undefined,
    );

    const group = partAttrs(instance.part("group", { value: "recent" }));
    const label = partAttrs(instance.part("group-label", { value: "recent" }));

    expect(group["aria-labelledby"]).toBe(label.id);
  } finally {
    instance.destroy();
  }
});

test("the sidebar renders on the server", () => {
  const html = checkServer(
    sidebar,
    { collapsible: true },
    `<root aria-label="Projects">
      <header><link href="/projects">Projects</link></header>
      <content>
        <group value="recent">
          <group-label>Recent</group-label>
          <group-content><list><item><link current>Paper<menu-badge>1</menu-badge></link></item></list></group-content>
        </group>
      </content>
      <footer></footer>
    </root>`,
  );

  expect(html).toContain('role="navigation"');
  expect(html).toContain('data-state="collapsed"');
  expect(html).toContain('data-slot="sidebar-header"');
  expect(html).toContain('data-slot="sidebar-content"');
  expect(html).toContain('data-slot="sidebar-footer"');
  expect(html).toContain('data-slot="sidebar-group-content"');
  expect(html).toContain('data-slot="sidebar-menu-badge"');
  expect(html).toContain('aria-current="page"');
});
