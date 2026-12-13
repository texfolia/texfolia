import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";
import {
  templateAddressSchema,
  useHostedTemplateSchema,
} from "#/features/templates/hosted";
import {
  createFromHostedTemplate,
  publishedTemplate,
} from "#/features/templates/hosted.server";

function templatePath(orgSlug: string, titleSlug: string) {
  return `/templates/${encodeURIComponent(orgSlug)}/${encodeURIComponent(titleSlug)}`;
}

export async function readHostedTemplate(orgSlug: string, titleSlug: string) {
  "use server";
  const event = requestEvent();
  event.response?.headers.set("Cache-Control", "private, no-store");
  const address = v.safeParse(templateAddressSchema, { orgSlug, titleSlug });
  if (!address.success) return null;
  const { db } = event.locals.web;
  const [template, session] = await Promise.all([
    publishedTemplate(db, address.output),
    readSession(event),
  ]);
  if (!template) return null;
  return {
    template: {
      title: template.title,
      organizationName: template.organizationName,
      description: template.description,
      license: template.license,
      paths: template.paths,
    },
    signedIn: Boolean(session),
  };
}

export async function copyHostedTemplate(
  orgSlug: string,
  titleSlug: string,
  name: string,
) {
  "use server";
  const data = v.parse(useHostedTemplateSchema, { orgSlug, titleSlug, name });
  const event = requestEvent();
  const session = await readSession(event);
  if (!session) throw loginRedirect(templatePath(orgSlug, titleSlug));
  return (
    await createFromHostedTemplate({
      db: event.locals.web.db,
      bucket: env.SOURCES,
      userId: session.user.id,
      data,
    })
  ).id;
}

export const loadHostedTemplate = query(readHostedTemplate, "hosted-template");
