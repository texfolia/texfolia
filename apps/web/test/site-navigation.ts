import assert from "node:assert/strict";

import { chromium } from "playwright";

import { assertLocalUrl } from "../../../scripts/local-environment.mts";

const origin = process.env.TEXFOLIA_E2E_URL ?? "http://localhost:3000";
assertLocalUrl(origin, "TEXFOLIA_E2E_URL");

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(origin, { waitUntil: "networkidle" });
  const agent = await page.evaluateHandle(async () => {
    // Vite resolves the bridge against the same ui-sdk instance as the app.
    const entry = "/@id/@ui-sdk/solid/agent";
    const sdk: typeof import("@ui-sdk/solid/agent") = await import(entry);
    return sdk.createAgent();
  });
  const controls = await agent.evaluate((bridge) => bridge.snapshot());
  for (const control of controls) {
    if (control.component !== "closed") assert.ok(control.label, control.ref);
  }
  const menu = controls.find((control) => control.label === "Main");
  assert.equal(menu?.component, "navigation-menu");
  const product = menu.items?.find((item) => item.label.includes("Product"));
  assert.ok(product);
  const opened = await agent.evaluate(
    (bridge, value) =>
      bridge.act({
        steps: [{ ref: "Main", action: "setValue", args: [value] }],
      }),
    product.value,
  );
  assert.ok(opened.ok, opened.error?.message);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: /^Compile API/ }).waitFor();
  const result = await agent.evaluate((bridge) =>
    bridge.act({
      steps: [
        { ref: "Main", action: "close" },
        { ref: "Sign in", action: "press" },
      ],
    }),
  );
  assert.ok(result.ok, result.error?.message);
  await page.waitForURL(new URL("/login", origin).href);
  const email = page.getByRole("textbox", { name: "Email" });
  await email.waitFor();
  const input = await agent.evaluate((bridge) =>
    bridge.act({
      steps: [
        { ref: "Email", action: "setValue", args: ["reader@example.com"] },
      ],
    }),
  );
  assert.ok(input.ok, input.error?.message);
  assert.equal(await email.inputValue(), "reader@example.com");
} finally {
  await browser.close();
}
