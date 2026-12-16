import { describe, expect, test } from "bun:test";

import {
  projectPermissions,
  projectRoleLabels,
  projectRoles,
  roleAllows,
  strongerRole,
} from "./roles";

describe("project roles", () => {
  test("orders viewer < reviewer < editor", () => {
    expect(projectRoles).toEqual(["viewer", "reviewer", "editor"]);
    expect(projectRoleLabels.reviewer).toBe("Can review");
  });

  test("roleAllows enforces read, review, and write hierarchy", () => {
    expect(roleAllows("viewer", "read")).toBe(true);
    expect(roleAllows("viewer", "review")).toBe(false);
    expect(roleAllows("viewer", "write")).toBe(false);

    expect(roleAllows("reviewer", "read")).toBe(true);
    expect(roleAllows("reviewer", "review")).toBe(true);
    expect(roleAllows("reviewer", "write")).toBe(false);

    expect(roleAllows("editor", "read")).toBe(true);
    expect(roleAllows("editor", "review")).toBe(true);
    expect(roleAllows("editor", "write")).toBe(true);
  });

  test("strongerRole picks the higher-ranked role", () => {
    expect(strongerRole("viewer", "reviewer")).toBe("reviewer");
    expect(strongerRole("reviewer", "editor")).toBe("editor");
    expect(strongerRole("editor", "reviewer")).toBe("editor");
    expect(strongerRole(null, "reviewer")).toBe("reviewer");
  });

  test("projectPermissions sets canReview and canWrite and blocks guests", () => {
    expect(projectPermissions("viewer")).toEqual({
      role: "viewer",
      canReview: false,
      canWrite: false,
      guest: false,
    });
    expect(projectPermissions("reviewer")).toEqual({
      role: "reviewer",
      canReview: true,
      canWrite: false,
      guest: false,
    });
    expect(projectPermissions("editor")).toEqual({
      role: "editor",
      canReview: true,
      canWrite: true,
      guest: false,
    });
    expect(projectPermissions("reviewer", true)).toEqual({
      role: "reviewer",
      canReview: false,
      canWrite: false,
      guest: true,
    });
  });
});
