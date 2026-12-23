import { describe, expect, test } from "bun:test";

import { applyConfigEdit, editConfig } from "@texfolia/latex";
import * as Y from "yjs";

import {
  COMMAND_HOTKEYS,
  createWorkspaceCommands,
  formatCommandShortcut,
} from "#lib/projects/commands.ts";

import {
  documentRoomName,
  mergeExternalRevision,
  parseRoomName,
  planEdits,
  projectRoomName,
  replaceText,
} from "./collaboration/doc";
import {
  classifyCompileOutcome,
  parseCompilerResponse,
} from "./compile/protocol";
import {
  canComment,
  canManage,
  canWrite,
  computeProjectRole,
  sha256Hex,
  strongerRole,
} from "./projects/access";
import { parseProjectConfigText } from "./projects/config";
import {
  buildNodePaths,
  normalizeRelativePath,
  pickMainFile,
  sanitizeNodeName,
} from "./projects/tree";

describe("project roles, access consistency, and paths", () => {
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
    // Restricted org project (memberRole = null): regular member has NO access
    expect(
      computeProjectRole({
        orgMemberRole: "member",
        projectMemberRole: null,
        teamRoles: [],
        collaboratorRoles: [],
      }),
    ).toBeNull();

    // Org admin/owner gets owner access even when memberRole is null
    expect(
      computeProjectRole({
        orgMemberRole: "admin",
        projectMemberRole: null,
        teamRoles: [],
        collaboratorRoles: [],
      }),
    ).toBe("owner");

    // Team role grants access and upgrades member role
    expect(
      computeProjectRole({
        orgMemberRole: "member",
        projectMemberRole: "viewer",
        teamRoles: ["editor"],
        collaboratorRoles: ["reviewer"],
      }),
    ).toBe("editor");
  });

  test("sanitizes node names and normalizes relative paths", () => {
    expect(sanitizeNodeName("main.tex")).toBe("main.tex");
    expect(sanitizeNodeName("../secret.tex")).toBeNull();
    expect(sanitizeNodeName("a/b.tex")).toBeNull();
    expect(normalizeRelativePath("/sections/intro.tex")).toBe(
      "sections/intro.tex",
    );
    expect(normalizeRelativePath("sections/../main.tex")).toBeNull();
  });

  test("builds nested node paths and picks main.tex", () => {
    const now = new Date();
    const nodes = buildNodePaths([
      {
        id: "folder-1",
        projectId: "p1",
        parentId: null,
        name: "sections",
        kind: "folder",
        objectKey: null,
        sizeBytes: 0n,
        draft: false,
        updatedAt: now,
      },
      {
        id: "file-2",
        projectId: "p1",
        parentId: "folder-1",
        name: "intro.tex",
        kind: "text",
        objectKey: "k2",
        sizeBytes: 42n,
        draft: false,
        updatedAt: now,
      },
      {
        id: "file-1",
        projectId: "p1",
        parentId: null,
        name: "main.tex",
        kind: "text",
        objectKey: "k1",
        sizeBytes: 120n,
        draft: false,
        updatedAt: now,
      },
    ]);

    expect(nodes.map((n) => n.path)).toEqual([
      "sections",
      "main.tex",
      "sections/intro.tex",
    ]);
    expect(pickMainFile(nodes)?.path).toBe("main.tex");
    expect(pickMainFile(nodes, "sections/intro.tex")?.path).toBe(
      "sections/intro.tex",
    );
  });

  test("computes deterministic SHA-256 hex digests", async () => {
    const h1 = await sha256Hex("hello texfolia");
    const h2 = await sha256Hex("hello texfolia");
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});

describe("authoritative texfolia.toml round trips", () => {
  test("parses and edits [compile] settings while preserving comments", async () => {
    const initial = `# Project toolchain config\n[compile]\nmain = "main.tex"\nengine = "pdflatex"\n`;
    const parsed = await parseProjectConfigText(initial);
    expect(parsed.config).toBeDefined();
    expect(parsed.config?.compile?.engine).toBe("pdflatex");
    expect(parsed.config?.compile?.main).toBe("main.tex");

    let updated = applyConfigEdit(
      initial,
      editConfig(initial, ["compile", "engine"], "xelatex"),
    );
    updated = applyConfigEdit(
      updated,
      editConfig(updated, ["compile", "main"], "paper/root.tex"),
    );

    expect(updated).toContain("# Project toolchain config");
    const reparsed = await parseProjectConfigText(updated);
    expect(reparsed.config).toBeDefined();
    expect(reparsed.config?.compile?.engine).toBe("xelatex");
    expect(reparsed.config?.compile?.main).toBe("paper/root.tex");
  });

  test("rejects invalid texfolia.toml", async () => {
    const invalid = `[compile]\nengine = "nonexistent-engine"\n`;
    const parsed = await parseProjectConfigText(invalid);
    expect(parsed.config).toBeUndefined();
    expect(parsed.diagnostics.length).toBeGreaterThan(0);
  });
});

describe("PartyServer Yjs collaboration convergence", () => {
  test("encodes and parses room names", () => {
    expect(parseRoomName(documentRoomName("proj-123", "node-456"))).toEqual({
      projectId: "proj-123",
      nodeId: "node-456",
    });
    expect(parseRoomName(projectRoomName("proj-123"))).toEqual({
      projectId: "proj-123",
      nodeId: null,
    });
  });

  test("plans targeted edits against one version of the text", () => {
    const text = "First line.\nSecond line.\nThird line.\n";
    expect(
      planEdits(text, [
        { oldText: "Third", newText: "Last" },
        { oldText: "First line.\n", newText: "" },
      ]),
    ).toMatchObject({ ok: true, text: "Second line.\nLast line.\n" });
    for (const [edits, error] of [
      [[{ oldText: "Fourth", newText: "" }], "no longer contains"],
      [[{ oldText: "line.", newText: "" }], "More than one passage"],
      [
        [
          { oldText: "First line", newText: "a" },
          { oldText: "line.\nSecond", newText: "b" },
        ],
        "overlap",
      ],
    ] as const) {
      const plan = planEdits(text, [...edits]);
      expect(plan.ok ? "" : plan.error).toContain(error);
    }
  });

  test("converges rapid edits, two collaborators, reconnects, and external writes", () => {
    const serverDoc = new Y.Doc();
    serverDoc.getText("content").insert(0, "Title\nBody\n");

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(serverDoc));
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(serverDoc));

    // Rapid sequential edits from A
    const updatesA: Uint8Array[] = [];
    docA.on("update", (u) => updatesA.push(u));
    for (const ch of ["A", "1", "2", "3", "\n"]) {
      docA.getText("content").insert(docA.getText("content").length, ch);
    }

    // Concurrent offline edit from B at top
    const updatesB: Uint8Array[] = [];
    docB.on("update", (u) => updatesB.push(u));
    docB.getText("content").insert(0, "Header\n");

    // Server receives A's rapid edits and B's reconnect edits
    for (const u of updatesA) Y.applyUpdate(serverDoc, u);
    for (const u of updatesB) Y.applyUpdate(serverDoc, u);

    // A write from outside the editors changes the middle
    const beforeExternal = serverDoc.getText("content").toString();
    expect(beforeExternal).toBe("Header\nTitle\nBody\nA123\n");
    replaceText(serverDoc, "Header\nTitle\nUpdated Body\nA123\n");

    // Both clients sync from server and converge identically
    const fullState = Y.encodeStateAsUpdate(serverDoc);
    Y.applyUpdate(docA, fullState);
    Y.applyUpdate(docB, fullState);

    expect(docA.getText("content").toString()).toBe(
      "Header\nTitle\nUpdated Body\nA123\n",
    );
    expect(docB.getText("content").toString()).toBe(
      "Header\nTitle\nUpdated Body\nA123\n",
    );
  });

  test("merges disjoint external edits against the saved ancestor", () => {
    expect(mergeExternalRevision("draft", "saved", "saved")).toBe("draft");
    expect(mergeExternalRevision("saved", "saved", "next")).toBe("next");
    expect(mergeExternalRevision("next", "saved", "next")).toBe("next");
    expect(mergeExternalRevision("draft", "saved", "next")).toBeNull();
    expect(
      mergeExternalRevision(
        "Draft\nBody\n",
        "Title\nBody\n",
        "Title\nNew body\n",
      ),
    ).toBe("Draft\nNew body\n");
    expect(
      mergeExternalRevision(
        "New title, old body.",
        "Old title, old body.",
        "Old title, revised body.",
      ),
    ).toBe("New title, revised body.");
  });
});

describe("compile outcome classification and response parsing", () => {
  test("bills actual compiler time for success, user LaTeX failure, timeout, and post-start cancellation; excludes infra & queue failures", () => {
    expect(classifyCompileOutcome(200, 1200)).toEqual({
      outcome: "succeeded",
      billable: true,
    });
    expect(classifyCompileOutcome(422, 900)).toEqual({
      outcome: "latex_error",
      billable: true,
    });
    expect(classifyCompileOutcome(408, 60_000)).toEqual({
      outcome: "timeout",
      billable: true,
    });
    expect(classifyCompileOutcome(413, 3200)).toEqual({
      outcome: "output_too_large",
      billable: true,
    });
    expect(classifyCompileOutcome(409, 1500)).toEqual({
      outcome: "cancelled",
      billable: true,
    });
    expect(classifyCompileOutcome(409, 0)).toEqual({
      outcome: "cancelled",
      billable: false,
    });
    expect(classifyCompileOutcome(503, 0)).toEqual({
      outcome: "queue_unavailable",
      billable: false,
    });
    expect(classifyCompileOutcome(500, 400)).toEqual({
      outcome: "infra_error",
      billable: false,
    });
  });

  test("extracts compileMs and excludes queue waitMs from headers", async () => {
    const res = new Response(JSON.stringify({ error: "Cancelled" }), {
      status: 409,
      headers: {
        "Content-Type": "application/json",
        "X-Compile-Timing": JSON.stringify({ compileMs: 2450 }),
        "X-Compile-Placement": JSON.stringify({ waitMs: 8000 }),
      },
    });
    const parsed = await parseCompilerResponse(res);
    expect(parsed.outcome).toBe("cancelled");
    expect(parsed.billable).toBe(true);
    expect(parsed.compileMs).toBe(2450);
    expect(parsed.queueWaitMs).toBe(8000);
  });
});

describe("unified workspace command registry", () => {
  test("invokes the same action by ID and formats hotkeys via @tanstack/svelte-hotkeys", () => {
    let openedPanel = "";
    const registry = createWorkspaceCommands([
      {
        id: "panel.outline",
        label: "Show Outline panel",
        group: "view",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["panel.outline"],
        run: () => {
          openedPanel = "outline";
        },
      },
    ]);

    expect(registry.run("panel.outline")).toBe(true);
    expect(openedPanel).toBe("outline");
    expect(registry.shortcut("panel.outline")).toBe(
      formatCommandShortcut("Mod+Shift+O"),
    );
    expect(registry.shortcut("panel.outline").length).toBeGreaterThan(0);
  });
});
