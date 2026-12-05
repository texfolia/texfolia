import { expect, test } from "bun:test";

import { oldDocsRedirect } from "./old-host";

test("old docs URLs redirect permanently to the same page under /docs", () => {
  for (const [from, to] of [
    ["https://docs.texfolia.com/", "https://texfolia.com/docs"],
    ["https://docs.texfolia.com/sharing/", "https://texfolia.com/docs/sharing"],
    [
      "https://docs.texfolia.com/settings/?tab=usage",
      "https://texfolia.com/docs/settings?tab=usage",
    ],
    [
      "https://docs.texfolia.com/developers/packages/lint",
      "https://texfolia.com/docs/developers/packages/lint",
    ],
    [
      "https://docs.texfolia.com/llms.mdx/sharing.md",
      "https://texfolia.com/docs/llms.mdx/sharing.md",
    ],
    ["http://docs.localhost:3000/mcp/", "http://localhost:3000/docs/mcp"],
  ] as const) {
    const response = oldDocsRedirect(from);
    expect(response?.status).toBe(301);
    expect(response?.headers.get("Location")).toBe(to);
  }
});

test("other hosts are left alone", () => {
  expect(oldDocsRedirect("https://texfolia.com/docs/sharing")).toBeNull();
  expect(oldDocsRedirect("https://app.texfolia.com/projects")).toBeNull();
});
