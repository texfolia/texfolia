import * as v from "valibot";

import {
  keybindingsDocumentSchema,
  settingsDocumentSchema,
} from "#/lib/settings/settings-documents";

/** The account's documents, which its Durable Object syncs as Yjs text. */
export const accountDocumentIds = ["settings", "keybindings"] as const;
export type AccountDocumentId = (typeof accountDocumentIds)[number];

export const accountSessionSchema = v.object({
  userId: v.string(),
  name: v.string(),
});

/** Each document's limit, including its edit history. */
export const maxAccountDocumentBytes = 1024 * 1024;

/** A document's text: two-space JSON, `$schema` first, and a final newline. */
export function documentText(value: Readonly<Record<string, unknown>>) {
  const { $schema, ...rest } = value;
  return `${JSON.stringify($schema === undefined ? rest : { $schema, ...rest }, null, 2)}\n`;
}

const documentSchemas = {
  settings: settingsDocumentSchema,
  keybindings: keybindingsDocumentSchema,
} satisfies Record<AccountDocumentId, v.GenericSchema>;

/** The saved form of a document's text, or undefined while it is invalid. */
export function savedDocument(id: AccountDocumentId, text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = v.safeParse(documentSchemas[id], value);
  if (!parsed.success) return undefined;
  const { $schema: _schema, ...rest } = parsed.output as Record<
    string,
    unknown
  >;
  return rest;
}
