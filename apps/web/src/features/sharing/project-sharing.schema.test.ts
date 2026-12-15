import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  createShareLinkSchema,
  grantProjectAccessSchema,
} from "./project-sharing.schema";

const projectId = "00000000-0000-4000-8000-000000000001";

test("createShareLinkSchema allows bare links without a recipient email", () => {
  expect(v.parse(createShareLinkSchema, { projectId, role: "viewer" })).toEqual(
    {
      projectId,
      role: "viewer",
    },
  );
  expect(
    v.safeParse(createShareLinkSchema, { projectId, role: "editor" }).success,
  ).toBe(true);
  // Comment links no longer exist.
  expect(
    v.safeParse(createShareLinkSchema, { projectId, role: "commenter" })
      .success,
  ).toBe(false);
  // PDF-only links no longer exist.
  expect(
    v.safeParse(createShareLinkSchema, { projectId, role: "pdf" }).success,
  ).toBe(false);
});

test("createShareLinkSchema trims and lowercases an optional recipient email", () => {
  expect(
    v.parse(createShareLinkSchema, {
      projectId,
      role: "editor",
      recipientEmail: "  Reviewer@Example.COM ",
    }),
  ).toEqual({
    projectId,
    role: "editor",
    recipientEmail: "reviewer@example.com",
  });
  expect(
    v.safeParse(createShareLinkSchema, {
      projectId,
      role: "viewer",
      recipientEmail: "not-an-email",
    }).success,
  ).toBe(false);
});

test("grantProjectAccessSchema normalizes collaborator emails", () => {
  expect(
    v.parse(grantProjectAccessSchema, {
      projectId,
      email: "  CoAuthor@Example.COM ",
      role: "editor",
    }),
  ).toEqual({
    projectId,
    email: "coauthor@example.com",
    role: "editor",
  });
});
