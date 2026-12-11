import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";

import { ensureSession } from "#/lib/auth/auth.functions";

import {
  templateAddressSchema,
  templateDraftSchema,
  templateVisibilitySchema,
  useHostedTemplateSchema,
} from "./hosted";

export const getPublishedTemplate = createServerFn({ method: "GET" })
  .validator(templateAddressSchema)
  .handler(async ({ data, context }) => {
    const { publishedTemplate } = await import("./hosted.server");
    const template = await publishedTemplate(context.db, data);
    if (!template) return null;
    const { id: _id, ...summary } = template;
    return summary;
  });

export const createTemplateDraft = createServerFn({ method: "POST" })
  .validator(templateDraftSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { saveTemplateDraft } = await import("./hosted.server");
    await saveTemplateDraft({
      db: context.db,
      bucket: env.SOURCES,
      userId: session.user.id,
      data,
    });
  });

export const setTemplateVisibility = createServerFn({ method: "POST" })
  .validator(templateVisibilitySchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { changeTemplateVisibility } = await import("./hosted.server");
    await changeTemplateVisibility(context.db, session.user.id, data);
  });

export const createProjectFromHostedTemplate = createServerFn({
  method: "POST",
})
  .validator(useHostedTemplateSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { createFromHostedTemplate } = await import("./hosted.server");
    return createFromHostedTemplate({
      db: context.db,
      bucket: env.SOURCES,
      userId: session.user.id,
      data,
    });
  });
