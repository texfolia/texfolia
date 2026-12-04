import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { rateLimit } from "@texfolia/db/schema";
import { type BrowserContext, chromium, type Page } from "playwright";

import {
  authFixtureBindings,
  requireTestDb,
  reserveLocalPort,
} from "./harness";

// Signs in the way a person does on `bun run dev`: the real dev server, auth
// handler, Postgres, cookies and redirects, and Cloudflare's always-passing
// Turnstile test keys. Nothing between the browser and the app is mocked. The
// sign-in code comes from the email Miniflare writes to disk, and OAuth stops
// at the provider's authorize page, which needs a real account.
//
// NAT-559: the dev server used to start without sign-in settings, and every
// sign-in then failed with a 500. It must now refuse to start instead.

const { connectionString, db } = requireTestDb();
try {
  await db.execute('select 1 from "user" limit 1');
  // Earlier runs from this address count toward the sign-in rate limits.
  await db.delete(rateLimit);
} catch (cause) {
  throw new Error("Push the schema first: bun run db:push", { cause });
} finally {
  await db.$client.end();
}
const { port, origin } = await reserveLocalPort();
const cwd = fileURLToPath(new URL("../", import.meta.url));

const signInEnv = {
  ...authFixtureBindings,
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: "sign-in-smoke-test-secret-at-least-32-characters",
  VITE_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  STRIPE_SECRET_KEY: "sk_test_sign_in",
  DATABASE_URL: connectionString,
  CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: connectionString,
  // Wrangler passes .env files, not the process environment, to the Worker.
  CLOUDFLARE_INCLUDE_PROCESS_ENV: "true",
  // Only GitHub is configured, as a developer might have it.
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GITLAB_CLIENT_ID: "",
  GITLAB_CLIENT_SECRET: "",
  MICROSOFT_CLIENT_ID: "",
  MICROSOFT_CLIENT_SECRET: "",
};

function devServer(env: Record<string, string>) {
  return Bun.spawn(
    [
      "bun",
      "run",
      "vite",
      "dev",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    {
      cwd,
      // Process variables win over apps/web/.env, in Vite and in Wrangler.
      env: { ...(process.env as Record<string, string>), ...env },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
}

// 1. A dev server without sign-in settings refuses to start and names them.
// Empty values count as missing, and win over apps/web/.env.
async function checkMissingSettings() {
  const server = devServer({
    ...signInEnv,
    TURNSTILE_SECRET: "",
    GITHUB_CLIENT_ID: "",
  });
  const exited = await Promise.race([
    server.exited,
    Bun.sleep(60_000).then(() => "timeout" as const),
  ]);
  if (exited === "timeout") server.kill();
  assert.notEqual(exited, "timeout", "The dev server started anyway");
  assert.notEqual(exited, 0);
  const output =
    (await new Response(server.stdout).text()) +
    (await new Response(server.stderr).text());
  assert.match(
    output,
    /Sign-in is not configured\. Set TURNSTILE_SECRET, GITHUB_CLIENT_ID \(see apps\/web\/\.env\.example\)\./,
  );
}
await checkMissingSettings();

// 2. With them, a person signs in, stays signed in, and signs out.
const server = devServer(signInEnv);
let log = "";
const mailFiles: { to: string; path: string }[] = [];
for (const stream of [server.stdout, server.stderr])
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      const text = decoder.decode(chunk, { stream: true });
      process.stderr.write(text);
      log += text;
      for (const [, to, path] of log.matchAll(
        /^To: (\S+)\n(?:.*\n)*?Text: (\S+)$/gm,
      ))
        if (!mailFiles.some((file) => file.path === path))
          mailFiles.push({ to: to!, path: path! });
    }
  })();

async function signInCode(email: string, after: number) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const file = mailFiles.slice(after).find(({ to }) => to === email);
    if (file) {
      const code = /\b\d{6}\b/.exec(await readFile(file.path, "utf8"))?.[0];
      assert(code, "The sign-in email has no code");
      return code;
    }
    await Bun.sleep(100);
  }
  throw new Error(`No sign-in email reached ${email}`);
}

async function expectSignedOut(context: BrowserContext, page: Page) {
  for (const path of ["/projects", "/settings/account"]) {
    await page.goto(new URL(path, origin).href);
    await page.waitForURL((url) => url.pathname === "/login");
    assert.equal(new URL(page.url()).searchParams.get("redirectTo"), path);
  }
  const cookies = await context.cookies(origin);
  assert(!cookies.some(({ name }) => name.startsWith("better-auth.session")));
  const response = await page.request.get(`${origin}/api/auth/get-session`);
  assert.equal(await response.text(), "null");
}

async function signInWithEmail(page: Page, email: string) {
  const send = page.getByRole("button", {
    name: "Continue with email",
    exact: true,
  });
  // Enabled once the page has hydrated and Turnstile has returned a token.
  // Typing earlier would be lost when React hydrates the field.
  await send.and(page.locator(":enabled")).waitFor({ timeout: 30_000 });
  await page.getByLabel("Email", { exact: true }).fill(email);
  const sent = mailFiles.length;
  await send.click();
  const code = await signInCode(email, sent);
  await page.getByLabel("Sign-in code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Verify", exact: true }).click();
}

async function expectSignedIn(
  context: BrowserContext,
  page: Page,
  email: string,
) {
  await page.waitForURL((url) => url.pathname === "/projects", {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Account menu" }).waitFor();
  assert(
    await page.getByRole("button", { name: "Account menu" }).textContent(),
  );
  assert.match(
    (await page.getByRole("button", { name: "Account menu" }).textContent())!,
    new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  const session = (await context.cookies(origin)).find(
    ({ name }) => name === "better-auth.session_token",
  );
  assert(session, "No session cookie");
  assert(session.httpOnly, "The session cookie is readable from scripts");
  assert.equal(session.sameSite, "Lax");
  assert(session.expires > Date.now() / 1000 + 6 * 24 * 60 * 60);
  const response = await page.request.get(`${origin}/api/auth/get-session`);
  assert.equal((await response.json()).user.email, email);
}

const browser = await chromium.launch({ headless: true });
const errors: string[] = [];
try {
  const deadline = Date.now() + 120_000;
  while (true) {
    const ready = await fetch(new URL("/api/auth/ok", origin), {
      signal: AbortSignal.timeout(2000),
    }).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) break;
    assert(Date.now() < deadline, "The dev server did not start");
    assert.equal(server.exitCode, null, "The dev server exited");
    await Bun.sleep(500);
  }

  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  const email = `sign-in-${crypto.randomUUID()}@example.com`;

  await expectSignedOut(context, page);

  // A new account signs up with an email code and lands where it was going.
  await page.goto(`${origin}/login?redirectTo=%2Fprojects`);
  await signInWithEmail(page, email);
  await expectSignedIn(context, page, email);

  // Refreshing and opening another protected page keep the session.
  await page.reload();
  await expectSignedIn(context, page, email);
  await page.goto(`${origin}/settings/account`);
  await page.getByText(email).first().waitFor();
  assert.equal(new URL(page.url()).pathname, "/settings/account");

  // Signing out ends the session in the browser and on the server.
  await page.goto(`${origin}/projects`);
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL(`${origin}/`);
  await expectSignedOut(context, page);

  // The same account signs in again.
  await page.goto(`${origin}/login?redirectTo=%2Fprojects`);
  await signInWithEmail(page, email);
  await expectSignedIn(context, page, email);

  // OAuth: the button reaches the provider with Better Auth's callback URL.
  const social = await browser.newContext();
  const socialPage = await social.newPage();
  await socialPage.route("https://github.com/**", (route) =>
    route.fulfill({ status: 200, body: "GitHub" }),
  );
  await socialPage.goto(`${origin}/login?redirectTo=%2Fprojects`);
  await socialPage
    .getByRole("button", { name: "Continue with email", exact: true })
    .and(socialPage.locator(":enabled"))
    .waitFor({ timeout: 30_000 });
  // Locally, providers without credentials are left out and say so.
  await socialPage.getByRole("button", { name: /Google/ }).click();
  await socialPage
    .getByRole("alert")
    .filter({ hasText: "This sign-in provider is unavailable" })
    .waitFor();

  const authorize = socialPage.waitForRequest((request) =>
    request.url().startsWith("https://github.com/login/oauth/authorize"),
  );
  await socialPage.getByRole("button", { name: /GitHub/ }).click();
  const url = new URL((await authorize).url());
  assert.equal(url.searchParams.get("client_id"), "fixture");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    `${origin}/api/auth/callback/github`,
  );
  const state = url.searchParams.get("state");
  assert(state);

  const signedIn = async () =>
    (await social.cookies(origin)).some(
      ({ name }) => name === "better-auth.session_token",
    );

  // A callback from another browser's attempt is refused on Better Auth's
  // error page.
  await socialPage.goto(
    `${origin}/api/auth/callback/github?code=forged&state=${encodeURIComponent(`${state}x`)}`,
  );
  assert.equal(
    socialPage.url(),
    `${origin}/api/auth/error?error=state_mismatch`,
  );
  assert(!(await signedIn()));

  // This browser's attempt with a code GitHub rejects returns to the login page
  // with a message, not a session. The Worker asks GitHub to exchange the code.
  await socialPage.goto(
    `${origin}/api/auth/callback/github?code=forged&state=${encodeURIComponent(state)}`,
  );
  await socialPage.waitForURL((next) => next.pathname === "/login");
  assert.equal(
    new URL(socialPage.url()).searchParams.get("redirectTo"),
    "/projects",
  );
  await socialPage
    .getByRole("alert")
    .filter({ hasText: "Sign-in could not be completed" })
    .waitFor();
  assert(!(await signedIn()));
  await social.close();

  assert.deepEqual(errors, []);
  console.log("Sign-in smoke test passed");
} finally {
  await browser.close();
  server.kill();
  await server.exited;
}
