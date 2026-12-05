import assert from "node:assert/strict";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import { builtServerWorkerOptions, reserveLocalPort } from "./harness";

// Runs the built Worker (`bun run build` first) and checks the documentation
// under /docs: pages, search, Markdown for agents, and the old docs host.
const { port, origin: localOrigin } = await reserveLocalPort();
const runtime = new Miniflare({
  ...convertV4MiniflareOptions(
    await builtServerWorkerOptions({
      name: "docs-test",
      // Documentation never queries Postgres.
      connectionString: "postgres://unused:unused@127.0.0.1:1/unused",
      bindings: {
        BETTER_AUTH_URL: localOrigin,
        BETTER_AUTH_SECRET: "docs-test-secret-at-least-32-characters-long",
        STRIPE_SECRET_KEY: "sk_test_docs",
      },
    }),
  ),
  port,
});

try {
  const origin = (await runtime.ready).origin;
  const get = (path: string, init?: RequestInit) =>
    fetch(new URL(path, origin), { redirect: "manual", ...init });

  const pages: [path: string, text: string][] = [
    ["/docs", "Texfolia Documentation"],
    ["/docs/getting-started", "Getting started"],
    ["/docs/projects", "Projects"],
    ["/docs/sharing", "Sharing"],
    ["/docs/organizations", "Organizations"],
    ["/docs/editor-workspace", "Editor workspace"],
    ["/docs/compiling", "Compiling"],
    ["/docs/spelling", "Spelling"],
    ["/docs/collaboration", "Collaboration"],
    ["/docs/git-integration", "Git integration"],
    ["/docs/ai-assistant", "AI assistant"],
    ["/docs/mcp", "MCP clients"],
    ["/docs/settings", "Settings"],
    ["/docs/keyboard-shortcuts", "Keyboard shortcuts"],
    ["/docs/themes", "Themes"],
    ["/docs/billing", "Plans and billing"],
    ["/docs/developers", "Developer documentation"],
    ["/docs/developers/lsp", "Language server"],
    ["/docs/developers/packages/cli", "texfolia"],
    [
      "/docs/developers/packages/codemirror-lang-latex",
      "@texfolia/codemirror-lang-latex",
    ],
    [
      "/docs/developers/packages/codemirror-lang-latex/highlighting",
      "Highlighting",
    ],
    [
      "/docs/developers/packages/codemirror-lang-latex/linting-and-completion",
      "Linting and completion",
    ],
    ["/docs/developers/packages/codemirror-lang-latex/api", "API reference"],
    ["/docs/developers/packages/latex", "@texfolia/latex"],
    ["/docs/developers/packages/latex-prose", "@texfolia/latex-prose"],
    ["/docs/developers/packages/lint", "@texfolia/lint"],
    ["/docs/developers/packages/synctex", "@texfolia/synctex"],
    ["/docs/developers/packages/fmt", "@texfolia/fmt"],
  ];

  // 1. Every page renders on the server, with its title, table of contents
  // and the docs stylesheet.
  for (const [path, text] of pages) {
    const response = await get(path);
    assert.equal(response.status, 200, `${path} should return 200`);
    const html = await response.text();
    assert.ok(html.includes(text), `${path} should include "${text}"`);
    assert.ok(
      /<title>[^<]+ \| Texfolia Docs<\/title>/.test(html),
      `${path} should have a docs title`,
    );
    assert.ok(
      /href="\/assets\/docs-[^"]+\.css"/.test(html),
      `${path} should load the docs stylesheet`,
    );
  }
  const sharing = await (await get("/docs/sharing")).text();
  assert.ok(sharing.includes('href="#share-links"'), "TOC links to headings");
  assert.ok(sharing.includes('id="nd-sidebar"'), "Sidebar renders");
  assert.ok(
    (await (await get("/docs/developers/packages/lint")).text()).includes(
      "shiki-themes",
    ),
    "Code blocks are highlighted",
  );

  // 2. Fumadocs' styles stay off the rest of the site.
  const home = await (await get("/")).text();
  assert.ok(!/\/assets\/docs-[^"]+\.css/.test(home), "/ skips docs styles");

  // 3. Unknown pages are 404s, and contributor docs aren't published.
  for (const path of [
    "/docs/does-not-exist",
    "/docs/local-development",
    "/docs/audits/nat-284",
  ])
    assert.equal((await get(path)).status, 404, `${path} should be a 404`);

  // 4. Search answers the queries the search dialog sends.
  for (const [term, url] of [
    ["share link", "/docs/sharing"],
    ["SyncTeX", "/docs/developers/packages/synctex"],
    ["Editor workspace", "/docs/editor-workspace"],
  ] as const) {
    const response = await get(`/api/search?query=${encodeURIComponent(term)}`);
    assert.equal(response.status, 200);
    const results: { url: string }[] = await response.json();
    assert.ok(
      results.some((result) => result.url.startsWith(url)),
      `search for "${term}" should find ${url}`,
    );
  }

  // 5. llms.txt lists every page as Markdown, and each one is served.
  const llms = await (await get("/docs/llms.txt")).text();
  const markdown = [...llms.matchAll(/\]\((\/docs\/llms\.mdx\/[^)]+\.md)\)/g)];
  assert.equal(markdown.length, pages.length, "llms.txt lists every page");
  for (const [, path] of markdown) {
    const response = await get(path!);
    assert.equal(response.status, 200, `${path} should return 200`);
    assert.ok((await response.text()).startsWith("# "), `${path} is Markdown`);
  }
  const full = await (await get("/docs/llms-full.txt")).text();
  assert.ok(full.includes("Getting started"));
  assert.ok(full.includes("@texfolia/synctex"));

  // 6. The old docs site redirects permanently, keeping the query string.
  for (const [from, to] of [
    ["/", "/docs"],
    ["/sharing/?ref=readme", "/docs/sharing?ref=readme"],
    ["/developers/packages/lint/", "/docs/developers/packages/lint"],
    ["/llms.txt", "/docs/llms.txt"],
  ] as const) {
    // The Worker sees the Host header; dispatchFetch would replace it.
    const response = await get(from, {
      headers: { Host: "docs.texfolia.com" },
    });
    assert.equal(response.status, 301, `${from} should redirect`);
    assert.equal(
      response.headers.get("Location"),
      `http://texfolia.com${to}`,
      `${from} should redirect to ${to}`,
    );
  }

  console.info(
    `Docs check passed: ${pages.length} pages, search, ${markdown.length} Markdown pages, and old-host redirects.`,
  );
} finally {
  await runtime.dispose();
}
