import { expect, test } from "bun:test";

import {
  checkWebUiSource,
  checkWorkspacePackageManifest,
} from "./repo-rules.mjs";

test("checkWebUiSource flags forbidden UI patterns", () => {
  const sample = [
    `import { toast } from "sonner";`,
    `import { Icon } from "lucide-react";`,
    `export function Bad() {`,
    `  return (`,
    `    <div className="space-y-2 text-emerald-600 dark:bg-muted bg-[#ff0000]">`,
    `      <Button asChild>Save (Cmd/Ctrl+S)</Button>`,
    `    </div>`,
    `  );`,
    `}`,
  ].join("\n");

  const errors = checkWebUiSource("apps/web/src/bad.tsx", sample);

  expect(errors.map((e) => /\[([^\]]+)\]/.exec(e)?.[1])).toEqual([
    "no-sonner",
    "tabler-icons-only",
    "no-space-utilities",
    "no-tailwind-palette-colors",
    "no-manual-dark-colors",
    "no-raw-hex-classes",
    "no-as-child",
    "no-hardcoded-cmd-ctrl",
  ]);
});

test("checkWebUiSource permits semantic tokens, negative space-x overlap, shiki dark var, and dark PDF page", () => {
  const sample = [
    `import { IconFile } from "@tabler/icons-react";`,
    `import { toast } from "@texfolia/ui/components/toast";`,
    `export function Good() {`,
    `  return (`,
    `    <div className="flex flex-col gap-2 text-muted-foreground -space-x-1.5">`,
    `      <code className="text-(--shiki-light) dark:text-(--shiki-dark)" />`,
    `      <div className="data-[pdf-dark=true]:[&_.react-pdf__Page]:bg-[#1a1a1a]!" />`,
    `      <Button render={<a href="/" />} nativeButton={false}>Go</Button>`,
    `    </div>`,
    `  );`,
    `}`,
  ].join("\n");

  expect(checkWebUiSource("apps/web/src/good.tsx", sample)).toEqual([]);
});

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
