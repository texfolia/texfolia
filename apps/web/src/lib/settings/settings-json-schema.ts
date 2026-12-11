import { toJsonSchema } from "@valibot/to-json-schema";

import {
  keybindingsDocumentSchema,
  settingsDocumentSchema,
} from "#/lib/settings/settings-documents";

/** The JSON Schemas of settings.json and keybindings.json, by file name. */
export const settingsJsonSchemas = {
  settings: toJsonSchema(settingsDocumentSchema, { target: "draft-07" }),
  keybindings: toJsonSchema(keybindingsDocumentSchema, { target: "draft-07" }),
};
