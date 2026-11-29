import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, type Page, type Route } from "playwright";

// Exercise the actual login route and auth client. Only external authentication
// and Turnstile responses are fixtures; no email or OAuth provider is contacted.
const portReservation = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => new Response(),
});
const port = portReservation.port;
await portReservation.stop(true);
assert(port);
const origin = process.env.LOGIN_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
assert(
  ["127.0.0.1", "localhost"].includes(new URL(origin).hostname),
  "Use a local app for login tests",
);
// Cloudflare's Vite plugin must run in Node, as it does under `bun run dev`.
const server = process.env.LOGIN_TEST_BASE_URL
  ? null
  : Bun.spawn(
      [
        "bun",
        "run",
        "vite",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--strictPort",
      ],
      {
        cwd: fileURLToPath(new URL("../", import.meta.url)),
        stdout: "inherit",
        stderr: "inherit",
      },
    );
const browser = await chromium.launch({ headless: true });
const browserErrors: string[] = [];
const turnstileScript = `
  let options;
  let serial = 0;
  const widgets = new Map();
  window.turnstile = {
    render(container, callbacks) {
      options = callbacks;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Complete security check';
      button.onclick = () => options.callback('login-test-token-' + ++serial);
      container.append(button);
      const id = 'login-test-widget-' + ++serial;
      widgets.set(id, button);
      return id;
    },
    reset() {},
    remove(id) {
      widgets.get(id)?.remove();
      widgets.delete(id);
    },
    execute() {},
    getResponse() { return ''; },
    isExpired() { return false; },
  };
  window.loginCaptcha = {
    expire: () => options['expired-callback'](),
    fail: () => options['error-callback']('provider unavailable'),
  };
  window[new URL(document.currentScript.src).searchParams.get('onload')]();
`;

type Reply =
  | { status: number; body: unknown; headers?: Record<string, string> }
  | "offline";
let sendReply: Reply = {
  status: 400,
  body: { code: "VERIFICATION_FAILED" },
};
let verifyReply: Reply = { status: 400, body: { code: "INVALID_OTP" } };
let socialReply: Reply = { status: 404, body: { code: "PROVIDER_NOT_FOUND" } };
let releaseRequest: Promise<void> | undefined;
const codeRequests: { body: Record<string, unknown>; token: string }[] = [];
const socialRequests: {
  provider: string;
  callbackURL: string;
  errorCallbackURL: string;
}[] = [];

async function reply(route: Route, response: Reply) {
  await releaseRequest;
  if (response === "offline") return route.abort("internetdisconnected");
  await route.fulfill({
    status: response.status,
    contentType: "application/json",
    body: JSON.stringify(response.body),
    headers: response.headers,
  });
}

async function visibleError(page: Page, text: string) {
  await page.getByRole("alert").filter({ hasText: text }).waitFor();
}

async function captcha(page: Page) {
  await page.getByRole("button", { name: "Complete security check" }).click();
}

const emailButton = (page: Page) =>
  page.getByRole("button", { name: "Continue with email", exact: true });

async function continueWithEmail(page: Page) {
  await page.getByLabel("Email", { exact: true }).fill("person@example.com");
  await captcha(page);
  await emailButton(page).click();
}

async function enterCode(page: Page, code = "123456") {
  await page.getByLabel("Sign-in code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Verify", exact: true }).click();
}

try {
  const deadline = Date.now() + 60_000;
  while (true) {
    try {
      if (
        (
          await fetch(new URL("/login", origin), {
            signal: AbortSignal.timeout(1000),
          })
        ).ok
      )
        break;
    } catch {}
    assert(Date.now() < deadline, "Local login page did not become ready");
    await Bun.sleep(100);
  }
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await context.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: turnstileScript,
    }),
  );
  await context.route("**/api/auth/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/email-otp/send-verification-otp") {
      codeRequests.push({
        body: request.postDataJSON(),
        token: request.headers()["x-captcha-response"] ?? "",
      });
      return reply(route, sendReply);
    }
    if (path === "/api/auth/sign-in/email-otp") {
      return reply(route, verifyReply);
    }
    if (path === "/api/auth/sign-in/social") {
      socialRequests.push(request.postDataJSON());
      return reply(route, socialReply);
    }
    return route.fulfill({ contentType: "application/json", body: "null" });
  });
  await context.route("**/projects", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<h1>Projects destination</h1>",
    }),
  );
  await context.route(
    (url) => url.pathname.startsWith("/accept-invitation/"),
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<h1>Invitation destination</h1>",
      }),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /content security policy/i.test(message.text())
    )
      browserErrors.push(message.text());
  });
  await page.clock.install();
  const login = async (redirectTo?: string, error?: string) => {
    const url = new URL("/login", origin);
    if (redirectTo !== undefined)
      url.searchParams.set("redirectTo", redirectTo);
    if (error) url.searchParams.set("error", error);
    await page.goto(url.href);
    await page
      .getByRole("button", { name: "Complete security check" })
      .waitFor();
  };

  const capture = async (name: string) => {
    const directory = process.env.LOGIN_TEST_ARTIFACT_DIR;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await page.screenshot({
      path: join(directory, `${name}.png`),
      fullPage: true,
      animations: "disabled",
    });
  };

  console.info(
    "Checking keyboard access to the sign-in form at public viewport widths",
  );
  for (const width of [1440, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await login();
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to form" });
    assert(
      await skip.evaluate((element) => element === document.activeElement),
    );
    const bounds = await skip.boundingBox();
    assert(bounds && bounds.width > 1 && bounds.height > 1);
    assert(bounds.x >= 0 && bounds.x + bounds.width <= width);
    await capture(`skip-link-${width}`);
    await page.keyboard.press("Enter");
    const form = page.getByRole("form", { name: "Sign in", exact: true });
    assert(
      await form.evaluate((element) => element === document.activeElement),
    );
    await page.keyboard.press("Tab");
    assert(
      await page
        .getByRole("button", { name: "Continue with GitHub" })
        .evaluate((element) => element === document.activeElement),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      `The sign-in page scrolls sideways at ${width}px`,
    );
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  console.info("Checking account creation on the login route");
  const invitation = "/accept-invitation/invitation-test?from=email";
  await login(invitation);
  assert.equal(
    await page
      .getByRole("navigation", { name: "Legal information" })
      .innerText(),
    "Read our Privacy Policy and Terms of Service.",
  );
  const href = await page
    .getByRole("link", { name: "Create an account" })
    .getAttribute("href");
  const signUpUrl = new URL(href ?? "", origin);
  assert.equal(signUpUrl.pathname, "/login");
  assert.equal(signUpUrl.searchParams.get("mode"), "sign-up");
  assert.equal(signUpUrl.searchParams.get("redirectTo"), invitation);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page
    .getByRole("heading", { name: "Create your Texfolia account" })
    .waitFor();
  await page.getByLabel("Name", { exact: true }).fill("New Author");
  const signIn = page.getByRole("link", { name: "Sign in", exact: true });
  const signInHref = new URL((await signIn.getAttribute("href")) ?? "", origin);
  assert.equal(signInHref.pathname, "/login");
  assert.equal(signInHref.searchParams.get("mode"), null);
  assert.equal(signInHref.searchParams.get("redirectTo"), invitation);
  await signIn.click();
  await page.getByRole("heading", { name: "Sign in to Texfolia" }).waitFor();
  for (const retired of ["/sign-in", "/sign-up", "/billing"]) {
    const response = await page.request.get(`${origin}${retired}`, {
      maxRedirects: 0,
    });
    assert.equal(response.status(), 404, `${retired} has been removed`);
  }
  assert.equal(
    await page.getByRole("link", { name: "Forgot password?" }).count(),
    0,
  );

  console.info(
    "Checking email-code failures, network recovery, and fresh CAPTCHA tokens",
  );
  await login();
  await capture("sign-in-desktop");
  await page.getByLabel("Email", { exact: true }).fill("person@example.com");
  assert(await emailButton(page).isDisabled(), "Email needs a CAPTCHA");
  await captcha(page);
  await emailButton(page).click();
  await visibleError(page, "security check could not be verified");
  assert.equal(
    await page.getByLabel("Email", { exact: true }).inputValue(),
    "person@example.com",
  );
  assert(await emailButton(page).isDisabled(), "Each token works once");
  sendReply = "offline";
  await captcha(page);
  await emailButton(page).click();
  await visibleError(page, "Check your connection");
  sendReply = {
    status: 429,
    body: { message: "Too many requests" },
    headers: { "X-Retry-After": "90" },
  };
  await captcha(page);
  await emailButton(page).click();
  await visibleError(page, "Too many attempts");
  await page.getByText("Try again in 90s.", { exact: true }).waitFor();
  await captcha(page);
  assert(await emailButton(page).isDisabled());
  await page.clock.fastForward(91_000);
  assert(await emailButton(page).isEnabled());
  assert.equal(
    new Set(codeRequests.map(({ token }) => token)).size,
    codeRequests.length,
  );
  assert(
    codeRequests.every(({ token }) => token.startsWith("login-test-token-")),
  );
  assert(
    codeRequests.every(
      ({ body }) =>
        body.email === "person@example.com" && body.type === "sign-in",
    ),
  );

  console.info("Checking the email code step");
  sendReply = { status: 200, body: { success: true } };
  await login();
  await continueWithEmail(page);
  await page
    .getByRole("heading", { name: "Enter your sign-in code" })
    .waitFor();
  const code = page.getByLabel("Sign-in code", { exact: true });
  assert.equal(await code.getAttribute("autocomplete"), "one-time-code");
  assert.equal(await code.getAttribute("inputmode"), "numeric");
  await code.fill("123456");
  const verify = page.getByRole("button", { name: "Verify", exact: true });
  await verify.click();
  await visibleError(page, "That code is incorrect");
  await capture("code-step-desktop");
  verifyReply = { status: 400, body: { code: "OTP_EXPIRED" } };
  await code.fill("123456");
  await verify.click();
  await visibleError(page, "That code has expired");
  verifyReply = { status: 403, body: { code: "TOO_MANY_ATTEMPTS" } };
  await code.fill("123456");
  await verify.click();
  await visibleError(page, "Too many incorrect codes");
  await page.getByRole("button", { name: "Use a different email" }).click();
  await page.getByRole("heading", { name: "Sign in to Texfolia" }).waitFor();
  verifyReply = { status: 200, body: { token: "fixture-session" } };
  await continueWithEmail(page);
  await code.fill("654321");
  await verify.click();
  await page.waitForURL(new URL("/projects", origin).href);
  verifyReply = { status: 400, body: { code: "INVALID_OTP" } };

  console.info("Checking OAuth failures and safe callback paths");
  await login(invitation);
  for (const provider of ["GitHub", "GitLab", "Google", "Microsoft"]) {
    const heldSocial = Promise.withResolvers<void>();
    releaseRequest = heldSocial.promise;
    await page
      .getByRole("button", { name: `Continue with ${provider}`, exact: true })
      .click();
    const connecting = page.getByRole("button", {
      name: `Connecting to ${provider}…`,
    });
    await connecting.waitFor();
    assert(await connecting.isDisabled());
    heldSocial.resolve();
    releaseRequest = undefined;
    await visibleError(page, "provider is unavailable");
    assert.equal(socialRequests.at(-1)?.callbackURL, invitation);
    assert.equal(
      socialRequests.at(-1)?.errorCallbackURL,
      `/login?redirectTo=${encodeURIComponent(invitation)}`,
    );
  }
  socialReply = "offline";
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await visibleError(page, "Check your connection");
  await login(invitation, "access_denied");
  await visibleError(page, "Sign-in could not be completed");

  console.info("Checking a failed Turnstile script load and reload recovery");
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.abort(),
  );
  await page.goto(new URL("/login", origin).href);
  await visibleError(page, "security check is unavailable");
  assert(await emailButton(page).isDisabled());
  assert(
    await page
      .getByRole("button", { name: "Continue with GitHub" })
      .isEnabled(),
  );
  await capture("captcha-unavailable");
  await page.unroute("https://challenges.cloudflare.com/**");
  await page.getByRole("button", { name: "Retry security check" }).click();
  await page.getByRole("button", { name: "Complete security check" }).waitFor();

  console.info(
    "Checking successful sign-in, invitation returns, and unsafe redirects",
  );
  sendReply = { status: 200, body: { success: true } };
  verifyReply = {
    status: 200,
    body: {
      token: "fixture-session",
      user: { id: "login-test", email: "person@example.com" },
    },
  };
  for (const [target, expected] of [
    [undefined, "/projects"],
    [invitation, invitation],
    ["https://attacker.example", "/projects"],
    ["//attacker.example", "/projects"],
    ["/\\attacker.example", "/projects"],
    ["/\n/attacker.example", "/projects"],
  ]) {
    await login(target);
    await continueWithEmail(page);
    const heldSignIn = Promise.withResolvers<void>();
    releaseRequest = heldSignIn.promise;
    await enterCode(page);
    const verifying = page.getByRole("button", {
      name: "Verifying…",
      exact: true,
    });
    await verifying.waitFor();
    assert(await verifying.isDisabled());
    heldSignIn.resolve();
    releaseRequest = undefined;
    await page.waitForURL(new URL(expected ?? "", origin).href);
    await page.getByRole("heading", { name: /destination/ }).waitFor();
  }

  console.info("Checking the last-used sign-in badge");
  await context.addCookies([
    {
      name: "better-auth.last_used_login_method",
      value: "github",
      url: origin,
    },
  ]);
  await login();
  await page
    .getByRole("button", { name: "Continue with GitHub" })
    .locator("xpath=..")
    .getByText("Last used", { exact: true })
    .waitFor();
  await context.addCookies([
    {
      name: "better-auth.last_used_login_method",
      value: "email-otp",
      url: origin,
    },
  ]);
  await login();
  await page
    .getByRole("button", { name: "Continue with email", exact: true })
    .locator("xpath=..")
    .getByText("Last used", { exact: true })
    .waitFor();
  assert.equal(await page.getByText("Last used", { exact: true }).count(), 1);

  assert.deepEqual(browserErrors, []);
  console.info("Rendered login flow passed");
} finally {
  await browser.close();
  server?.kill();
  await server?.exited;
}
