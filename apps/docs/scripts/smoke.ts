import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { staticClient } from "fumadocs-core/search/client/orama-static";
import { unstable_startWorker } from "wrangler";

assert.ok(
  existsSync(new URL("../out/index.html", import.meta.url)),
  "apps/docs/out/index.html is missing. Run `bun run --cwd apps/docs build` first.",
);

const worker = await unstable_startWorker({
  config: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)),
  dev: { server: { port: 0 }, inspector: false },
});

try {
  const baseUrl = (await worker.url).origin;
  // 1. User guides and developer pages render with 200.
  const expectedPages: Array<[string, string]> = [
    ["/", "Texfolia Documentation"],
    ["/getting-started/", "Getting started"],
    ["/projects/", "Projects"],
    ["/sharing/", "Sharing"],
    ["/organizations/", "Organizations"],
    ["/editor-workspace/", "Editor workspace"],
    ["/compiling/", "Compiling"],
    ["/cloud-compilation/", "Compile from your editor or CI"],
    ["/spelling/", "Spelling"],
    ["/collaboration/", "Collaboration"],
    ["/git-integration/", "Git integration"],
    ["/ai-assistant/", "AI assistant"],
    ["/mcp/", "MCP clients"],
    ["/settings/", "Settings"],
    ["/keyboard-shortcuts/", "Keyboard shortcuts"],
    ["/themes/", "Themes"],
    ["/billing/", "Plans and billing"],
    ["/developers/", "Developer documentation"],
    ["/developers/lsp/", "Language server"],
    ["/developers/compile-api/", "Compile API"],
    ["/developers/packages/cli/", "texfolia"],
    [
      "/developers/packages/codemirror-lang-latex/",
      "@texfolia/codemirror-lang-latex",
    ],
    [
      "/developers/packages/codemirror-lang-latex/highlighting/",
      "Highlighting",
    ],
    [
      "/developers/packages/codemirror-lang-latex/linting-and-completion/",
      "Linting and completion",
    ],
    ["/developers/packages/codemirror-lang-latex/api/", "API reference"],
    ["/developers/packages/latex/", "@texfolia/latex"],
    ["/developers/packages/latex-prose/", "@texfolia/latex-prose"],
    ["/developers/packages/lint/", "@texfolia/lint"],
    ["/developers/packages/synctex/", "@texfolia/synctex"],
    ["/developers/packages/fmt/", "@texfolia/fmt"],
  ];

  for (const [pathname, expectedText] of expectedPages) {
    const res = await fetch(`${baseUrl}${pathname}`, { redirect: "manual" });
    assert.equal(res.status, 200, `${pathname} should return 200`);
    const html = await res.text();
    assert.ok(
      html.includes(expectedText),
      `${pathname} should include "${expectedText}"`,
    );
    assert.match(html, /<title>[^<]+ \| Texfolia Docs<\/title>/);
    assert.ok(
      html.includes(
        `rel="canonical" href="https://docs.texfolia.com${pathname}"`,
      ),
    );
  }

  const sharing = await (await fetch(`${baseUrl}/sharing/`)).text();
  assert.match(sharing, /id="nd-sidebar"/);
  assert.match(sharing, /id="nd-toc"/);
  assert.match(sharing, /href="#share-links"/);
  assert.match(
    await (await fetch(`${baseUrl}/developers/packages/lint/`)).text(),
    /shiki-themes/,
  );

  // 2. Non-trailing-slash URLs redirect to the trailing-slash canonical URL.
  for (const slug of [
    "/getting-started",
    "/editor-workspace",
    "/developers",
    "/developers/packages/synctex",
  ]) {
    const res = await fetch(`${baseUrl}${slug}`, { redirect: "manual" });
    assert.equal(res.status, 307, `${slug} should redirect with 307`);
    assert.equal(
      res.headers.get("location"),
      `${slug}/`,
      `${slug} should redirect to ${slug}/`,
    );
  }

  // 3. Static search index serves JSON and answers real Fumadocs static search queries.
  const searchRes = await fetch(`${baseUrl}/api/search`);
  assert.equal(searchRes.status, 200, "/api/search should return 200");
  assert.ok(
    searchRes.headers.get("content-type")?.includes("application/json"),
    "/api/search should serve application/json via _headers",
  );
  const searchClient = staticClient({ from: `${baseUrl}/api/search` });

  for (const [term, expectedUrl] of [
    ["share link", "/sharing"],
    ["SyncTeX", "/developers/packages/synctex"],
    ["Editor workspace", "/editor-workspace"],
  ] as const) {
    const results = await searchClient.search(term);
    const urls = results.map((hit) => hit.url);
    assert.ok(
      urls.some((url) => url.startsWith(expectedUrl)),
      `search for "${term}" should match ${expectedUrl} (got ${urls.join(", ")})`,
    );
  }

  // 4. llms.txt, llms-full.txt, and per-page Markdown files are served.
  const llmsRes = await fetch(`${baseUrl}/llms.txt`);
  assert.equal(llmsRes.status, 200, "/llms.txt should return 200");
  const llmsText = await llmsRes.text();
  const mdLinks = [...llmsText.matchAll(/\]\((\/llms\.mdx\/[^)]+\.md)\)/g)];
  assert.equal(
    mdLinks.length,
    expectedPages.length,
    `/llms.txt should link to all ${expectedPages.length} pages (found ${mdLinks.length})`,
  );

  for (const [, mdPath] of mdLinks) {
    assert.ok(mdPath);
    const res = await fetch(`${baseUrl}${mdPath}`);
    assert.equal(res.status, 200, `${mdPath} should return 200`);
    assert.match(res.headers.get("content-type") ?? "", /^text\/markdown/);
    const body = await res.text();
    assert.ok(body.startsWith("# "), `${mdPath} should start with a heading`);
  }

  const llmsFullRes = await fetch(`${baseUrl}/llms-full.txt`);
  assert.equal(llmsFullRes.status, 200, "/llms-full.txt should return 200");
  const llmsFullText = await llmsFullRes.text();
  assert.ok(
    llmsFullText.includes("Getting started") &&
      llmsFullText.includes("@texfolia/synctex"),
    "/llms-full.txt should include full guide contents",
  );

  // 5. Static asset cache headers and 404 fallback work.
  const homeHtml = await (await fetch(baseUrl)).text();
  const staticAssetMatch = /(\/_next\/static\/[^"']+\.css)/.exec(homeHtml);
  assert.ok(
    staticAssetMatch?.[1],
    "index.html should reference a static CSS asset",
  );
  const assetRes = await fetch(`${baseUrl}${staticAssetMatch[1]}`);
  assert.equal(assetRes.status, 200);
  assert.equal(
    assetRes.headers.get("cache-control"),
    "public, max-age=31536000, immutable",
  );

  const missingRes = await fetch(`${baseUrl}/does-not-exist/`);
  assert.equal(missingRes.status, 404, "unknown path should return 404");

  // Contributor docs live in the repository's docs/ folder, not on the site.
  for (const pathname of ["/local-development/", "/audits/nat-284/"]) {
    const res = await fetch(`${baseUrl}${pathname}`);
    assert.equal(res.status, 404, `${pathname} should not be published`);
  }

  console.info(
    `Docs smoke check passed (${expectedPages.length} pages, redirects, search queries, llms.txt, llms-full.txt, ${mdLinks.length} markdown routes, and static cache headers).`,
  );
} finally {
  await worker.dispose();
}
