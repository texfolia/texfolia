import { expect, test } from "bun:test";

import { checkWorkspacePackageManifest } from "./repo-rules.mjs";

test("checkWorkspacePackageManifest rejects CodeMirror and Tiptap in dependencies", () => {
  expect(
    checkWorkspacePackageManifest("packages/example/package.json", {
      name: "@texfolia/example",
      dependencies: { "@codemirror/state": "^6.0.0", "@tiptap/core": "^3.0.0" },
    }),
  ).toHaveLength(2);

  expect(
    checkWorkspacePackageManifest("packages/example/package.json", {
      name: "@texfolia/example",
      peerDependencies: { "@codemirror/state": "^6.0.0" },
    }),
  ).toEqual([]);
});
