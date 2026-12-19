import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eq } from "drizzle-orm";
import { chromium } from "playwright";

import { createDb } from "~/db";
import { apikey, session, subscription, user } from "~/db/schema";

import { assertLocalUrl } from "../../../scripts/local-environment.mts";
import { revokeCompileKey } from "../src/data/compile-key-store.server";
import { signSessionCookieValue } from "./harness";

// A 1x1 PNG for `\includegraphics`.
const figurePng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const databaseUrl = process.env.DATABASE_URL;
const secret = process.env.BETTER_AUTH_SECRET;
assert(
  databaseUrl && secret,
  "Set DATABASE_URL and BETTER_AUTH_SECRET for the running local app",
);
const origin = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
assertLocalUrl(origin, "BETTER_AUTH_URL");
assertLocalUrl(databaseUrl, "DATABASE_URL");
assert(new URL(databaseUrl).pathname.includes("test"), "Use a test database");
const cli = process.env.TEXFOLIA_SMOKE_CLI ?? "texfolia";
const db = createDb(databaseUrl);
const userId = crypto.randomUUID();
const token = crypto.randomUUID();
const directory = await mkdtemp(join(tmpdir(), "texfolia-public-compile-"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  const now = new Date();
  await db.insert(user).values({
    id: userId,
    name: "Compile smoke test",
    email: `${userId}@example.com`,
    emailVerified: true,
    createdAt: now,
  });
  await db.insert(session).values({
    id: crypto.randomUUID(),
    token,
    userId,
    createdAt: now,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  await db.insert(subscription).values({
    id: userId,
    referenceId: userId,
    plan: "pro",
    status: "active",
  });

  const context = await browser.newContext();
  await context.addCookies([
    {
      name: "better-auth.session_token",
      value: signSessionCookieValue(secret, token),
      url: origin,
    },
  ]);
  const page = await context.newPage();
  await page.goto(new URL("/settings/compile-keys", origin).href);

  async function createKey(label: string) {
    await page.getByLabel("Key name").fill(label);
    await page.getByRole("button", { name: "Create key" }).click();
    const field = page.getByLabel(
      "Copy this key now. Texfolia shows it only once.",
    );
    await field.waitFor();
    const key = await field.inputValue();
    assert.match(key, /^tf_compile_[\w-]+$/);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await page
      .getByRole("button", { name: `Revoke ${label}`, exact: true })
      .waitFor();
    return key;
  }
  const key = await createKey("Editor");
  const ciKey = await createKey("CI");
  const otherKey = await createKey("Second editor");
  const releaseKey = await createKey("Release");
  const stored = await db
    .select()
    .from(apikey)
    .where(eq(apikey.referenceId, userId));
  assert.equal(stored.length, 4);
  assert(
    stored.every(
      (row) => ![key, ciKey, otherKey, releaseKey].includes(row.key),
    ),
    "only hashes are stored",
  );
  const editorKey = stored.find((row) => row.name === "Editor");
  assert(editorKey);
  await revokeCompileKey(db, crypto.randomUUID(), editorKey.id);

  await mkdir(join(directory, "chapters"));
  await mkdir(join(directory, "images"));
  await writeFile(join(directory, "images", "figure.png"), figurePng);
  await writeFile(
    join(directory, "main.tex"),
    String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\input{chapters/one}
\includegraphics[width=2cm]{images/figure.png}
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`,
  );
  const chapter = join(directory, "chapters", "one.tex");
  await writeFile(
    chapter,
    String.raw`A chapter included from another file. \cite{example}`,
  );
  await writeFile(
    join(directory, "refs.bib"),
    "@book{example,author={Ada Example},title={Cloud Bibliography},publisher={Texfolia},year={2026}}",
  );
  const init = Bun.spawnSync(["git", "init", "-q"], { cwd: directory });
  assert.equal(init.exitCode, 0, init.stderr.toString());
  const output = join(directory, "out", "main.pdf");

  async function build(compileKey: string) {
    const run = Bun.spawn(
      [cli, "compile", "main.tex", "--output", "out/main.pdf"],
      {
        cwd: directory,
        env: {
          ...process.env,
          TEXFOLIA_API_URL: origin,
          TEXFOLIA_COMPILE_KEY: compileKey,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [status, stdout, stderr] = await Promise.all([
      run.exited,
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
    ]);
    return { status, stdout, stderr };
  }

  const compiled = await build(key);
  assert.equal(compiled.status, 0, compiled.stderr);
  assert.equal(compiled.stdout.trim(), output);
  const pdf = await Bun.file(output).bytes();
  assert.equal(new TextDecoder().decode(pdf.subarray(0, 5)), "%PDF-");

  await writeFile(chapter, String.raw`\natCompileUndefinedCommand`);
  const failed = await build(ciKey);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /HTTP 422, exit \d+/);
  assert.match(failed.stderr, /Undefined control sequence/);
  assert.match(failed.stderr, /natCompileUndefinedCommand/);
  assert.deepEqual(await Bun.file(output).bytes(), pdf);

  const api = new URL("/api/v1/compile", origin);
  const valid = JSON.stringify({
    mainFile: "main.tex",
    files: [
      {
        path: "main.tex",
        content: Buffer.from(
          String.raw`\documentclass{article}\begin{document}Allowance check\end{document}`,
        ).toString("base64"),
      },
    ],
  });
  const attempts = await Promise.all(
    [key, ciKey, otherKey, releaseKey].map(async (credential) => {
      const response = await fetch(api, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${credential}`,
          "Content-Type": "application/json",
        },
        body: valid,
      });
      await response.body?.cancel();
      return {
        status: response.status,
        retry: response.headers.get("Retry-After"),
      };
    }),
  );
  assert(
    attempts.some(({ status }) => status === 429),
    JSON.stringify(attempts),
  );
  assert(attempts.some(({ status }) => status === 200));
  assert(
    attempts
      .filter(({ status }) => status === 429)
      .every(({ retry }) => Number(retry) > 0),
  );

  await page
    .getByRole("button", { name: "Revoke Editor", exact: true })
    .click();
  await page.getByRole("button", { name: "Revoke key", exact: true }).click();
  await page
    .getByRole("button", { name: "Revoke Editor", exact: true })
    .waitFor({ state: "detached" });
  const revoked = await build(key);
  assert.equal(revoked.status, 1);
  assert.match(revoked.stderr, /HTTP 401/);
  if (process.env.TEXFOLIA_SMOKE_PDF)
    await copyFile(output, process.env.TEXFOLIA_SMOKE_PDF);
  console.info(
    "Created and revoked keys in Settings. Built a PDF, got raw failure logs, and hit the shared compile allowance.",
  );
} finally {
  await browser.close();
  await db.delete(subscription).where(eq(subscription.id, userId));
  await db.delete(user).where(eq(user.id, userId));
  await db.$client.end();
  await rm(directory, { recursive: true, force: true });
}
