import { describe, expect, test } from "bun:test";

import * as Y from "yjs";

import {
  changedLines,
  documentRoomName,
  mergeExternalRevision,
  parseRoomName,
  planEdits,
  projectRoomName,
  replaceText,
  undoEdits,
} from "./doc";

/** Applies edits to text, and expects each to match one place. */
function apply(text: string, edits: Parameters<typeof planEdits>[1]) {
  const plan = planEdits(text, edits);
  if (!plan.ok) throw new Error(plan.error);
  return plan.text;
}

describe("taking edits back", () => {
  test.each([
    ["a word", "one two three", [{ oldText: "two", newText: "2" }]],
    ["a deletion", "one two three", [{ oldText: " two", newText: "" }]],
    ["everything", "one", [{ oldText: "one", newText: "" }]],
    [
      "text that repeats",
      "same\n".repeat(50) + "other\n" + "same\n".repeat(50),
      [{ oldText: "other", newText: "same" }],
    ],
    [
      "edits next to each other",
      "a b c d",
      [
        { oldText: "a", newText: "aa" },
        { oldText: "b", newText: "" },
        { oldText: "d", newText: "a" },
      ],
    ],
    [
      "characters of two units",
      "😀".repeat(20) + "x" + "😀".repeat(20),
      [{ oldText: "x", newText: "y" }],
    ],
  ])("restores %s", (_name, text, edits) => {
    const plan = planEdits(text, edits);
    if (!plan.ok) throw new Error(plan.error);
    const undo = undoEdits(text, plan.changes);
    expect(apply(plan.text, undo)).toBe(text);
    for (const { oldText, newText } of undo) {
      expect(oldText.isWellFormed()).toBe(true);
      expect(newText.isWellFormed()).toBe(true);
    }
  });

  test("a replaced file is taken back line by line", () => {
    const line = (index: number) => `Line ${index} of a long enough file\n`;
    const text = Array.from({ length: 40 }, (_, index) => line(index)).join("");
    const next = text.replace(line(3), "Three\n").replace(line(30), "");
    const changes = changedLines(text, next);
    expect(changes).toHaveLength(2);
    const undo = undoEdits(text, changes);
    const later = next.replace(line(20), "Someone's line\n");
    expect(apply(later, undo)).toBe(text.replace(line(20), "Someone's line\n"));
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
