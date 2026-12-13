import * as v from "valibot";

import { projectNameSchema } from "#/features/projects/project.schema";

export const templateLicenses = ["CC-BY-4.0", "CC0-1.0"] as const;

const organizationId = v.pipe(v.string(), v.minLength(1));
const templateId = v.pipe(v.string(), v.uuid());
const slugPattern = /^[\p{Letter}\p{Number}]+(?:-[\p{Letter}\p{Number}]+)*$/u;

export const templateAddressSchema = v.object({
  orgSlug: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  titleSlug: v.pipe(v.string(), v.maxLength(80), v.regex(slugPattern)),
});

export const templateDraftSchema = v.object({
  organizationId,
  projectId: v.pipe(v.string(), v.uuid()),
  title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80)),
  description: v.pipe(v.string(), v.trim(), v.maxLength(1000)),
  license: v.picklist(templateLicenses),
});
export const templateVisibilitySchema = v.variant("action", [
  v.object({
    organizationId,
    templateId,
    action: v.literal("publish"),
    confirmedRights: v.literal(true),
  }),
  v.object({ organizationId, templateId, action: v.literal("unpublish") }),
  v.object({ organizationId, templateId, action: v.literal("discard") }),
]);
export const useHostedTemplateSchema = v.object({
  ...templateAddressSchema.entries,
  name: projectNameSchema,
});

export type TemplateAddress = v.InferOutput<typeof templateAddressSchema>;
export type TemplateDraft = v.InferOutput<typeof templateDraftSchema>;
export type TemplateVisibility = v.InferOutput<typeof templateVisibilitySchema>;
export type UseHostedTemplate = v.InferOutput<typeof useHostedTemplateSchema>;

export function templateSlug(title: string) {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .slice(0, 80)
    .replace(/^-|-$/g, "");
  if (!v.is(templateAddressSchema.entries.titleSlug, slug))
    throw new Error("Use a title with at least one letter or number.");
  return slug;
}
