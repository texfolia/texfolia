import { describe, expect, test } from "bun:test";

import {
  canComment,
  canManage,
  canWrite,
  computeProjectRole,
  sha256Hex,
  strongerRole,
} from "./access";

describe("project access", () => {
  test("enforces role capabilities", () => {
    expect(canWrite("owner")).toBe(true);
    expect(canWrite("editor")).toBe(true);
    expect(canWrite("reviewer")).toBe(false);
    expect(canWrite("viewer")).toBe(false);
    expect(canComment("reviewer")).toBe(true);
    expect(canComment("viewer")).toBe(false);
    expect(canManage("owner")).toBe(true);
    expect(canManage("editor")).toBe(false);
    expect(strongerRole("viewer", "editor")).toBe("editor");
    expect(strongerRole("owner", "reviewer")).toBe("owner");
  });

  test("computeProjectRole enforces org restrictions, team upgrades, and collaborator precedence", () => {
    expect(
      computeProjectRole({
        orgMemberRole: "member",
        projectMemberRole: null,
        teamRoles: [],
        collaboratorRoles: [],
      }),
    ).toBeNull();

    expect(
      computeProjectRole({
        orgMemberRole: "admin",
        projectMemberRole: null,
        teamRoles: [],
        collaboratorRoles: [],
      }),
    ).toBe("owner");

    expect(
      computeProjectRole({
        orgMemberRole: "member",
        projectMemberRole: "viewer",
        teamRoles: ["editor"],
        collaboratorRoles: ["reviewer"],
      }),
    ).toBe("editor");
  });

  test("computes deterministic SHA-256 hex digests", async () => {
    const h1 = await sha256Hex("hello texfolia");
    const h2 = await sha256Hex("hello texfolia");
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});
