import {
  compileEngineSchema,
  nodeNameSchema,
  sourcePathSchema,
} from "@texfolia/contracts";
import * as v from "valibot";

import { spellingLanguageSchema } from "#/lib/editor/spelling/languages";
import { sourceContentSchema } from "#/lib/storage";

import { isMainFileCandidate } from "./main-file";

export { nodeNameSchema };

export const createNodeSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.uuid()),
    projectId: v.pipe(v.string(), v.uuid()),
    parentId: v.pipe(v.string(), v.uuid()),
    name: nodeNameSchema,
    kind: v.picklist(["text", "folder", "binary"]),
    content: v.optional(sourceContentSchema),
  }),
  v.check(
    (node) => node.kind !== "binary" || node.content !== undefined,
    "Binary files require content",
  ),
  v.check(
    (node) => node.kind !== "folder" || node.content === undefined,
    "Folders cannot have content",
  ),
);

export const renameNodeSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  nodeId: v.pipe(v.string(), v.uuid()),
  parentId: v.pipe(v.string(), v.uuid()),
  name: nodeNameSchema,
});

export const projectNameSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "Please enter a project name."),
);

export const createProjectSchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
  name: projectNameSchema,
});

// Bounds mirror maxProjectPageSize in projects.server.ts.
export const projectsPageSchema = v.optional(
  v.object({
    cursor: v.optional(v.pipe(v.string(), v.uuid())),
    limit: v.optional(
      v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(200)),
    ),
  }),
);

export const projectIdSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
});

// How long a project stays in the trash before it is permanently deleted.
export const trashRetentionDays = 30;

export const renameProjectSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  name: projectNameSchema,
});
export const projectTagsSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  tags: v.pipe(
    v.array(
      v.pipe(
        v.string(),
        v.transform((name) => name.normalize("NFKC").trim().toLowerCase()),
        v.minLength(1),
        v.maxLength(32),
      ),
    ),
    v.maxLength(12),
    v.transform((tags) => [...new Set(tags)].sort()),
  ),
});
export const importProjectFilesSchema = v.object({
  name: projectNameSchema,
  files: v.pipe(
    v.array(
      v.object({
        path: sourcePathSchema,
        kind: v.picklist(["text", "binary"]),
        content: sourceContentSchema,
      }),
    ),
    v.minLength(1, "Choose at least one file."),
    v.maxLength(400, "Choose at most 400 files."),
  ),
});

export const projectFormattingSchema = v.object({
  indent: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(8)),
  wrap: v.boolean(),
  width: v.pipe(v.number(), v.integer(), v.minValue(40), v.maxValue(200)),
});

export const updateProjectFormattingSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  formatting: projectFormattingSchema,
});

export const updateProjectMainFileSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  /** Null returns to the default: main.tex, else the first .tex file. */
  mainFile: v.nullable(
    v.pipe(
      sourcePathSchema,
      v.check(isMainFileCandidate, "Choose a .tex file."),
    ),
  ),
});

export const updateProjectEngineSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  engine: compileEngineSchema,
});

export const updateProjectSpellingSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  language: spellingLanguageSchema,
  grammar: v.boolean(),
});
