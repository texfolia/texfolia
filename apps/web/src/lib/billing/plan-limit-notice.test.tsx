import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import {
  collaboratorLimitMessage,
  compileLimitMessage,
  sourceLimitMessage,
} from "#/lib/billing/plan-limit-messages";

import { PlanLimitNotice } from "./plan-limit-notice";

test("Free upload, storage, sharing, and compile errors offer a pricing link", () => {
  for (const message of [
    sourceLimitMessage("free", "file"),
    sourceLimitMessage("free", "project"),
    collaboratorLimitMessage(2, "free"),
    compileLimitMessage("Compilation timed out", "free"),
  ]) {
    const html = renderToStaticMarkup(<PlanLimitNotice message={message} />);

    expect(html).toContain(message.split(". ")[0]!);
    expect(html).toContain('href="/pricing"');
    expect(html).toContain("Compare plans to upgrade.");
  }

  expect(
    renderToStaticMarkup(
      <PlanLimitNotice message={sourceLimitMessage("pro", "file")} />,
    ),
  ).not.toContain("href");
});
