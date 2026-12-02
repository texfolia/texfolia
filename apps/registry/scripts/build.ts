import { rm } from "node:fs/promises";
import { resolve } from "node:path";

// Builds the registry into dist/: the item JSON that `shadcn add` reads in
// dist/r, the registry index, response headers, and a page listing the items.
import { $ } from "bun";

import registry from "../registry.json";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");
const namespace = "@texfolia";
const url = `${registry.homepage}/r/{name}.json`;

await rm(dist, { recursive: true, force: true });
// Bun runs the CLI, so building needs no Node.
await $`bun --bun x shadcn build ./registry.json --output ${resolve(dist, "r")}`.cwd(
  root,
);

// The index that `shadcn list` and `shadcn search` read. Paths name where
// each file installs, not where it lives in this repository.
await Bun.write(
  resolve(dist, "r/registry.json"),
  `${JSON.stringify(
    {
      ...registry,
      items: registry.items.map((item) => ({
        ...item,
        files: item.files.map(({ target, type }) => ({
          path: target,
          type,
          target,
        })),
      })),
    },
    null,
    2,
  )}\n`,
);

await Bun.write(
  resolve(dist, "_headers"),
  `/r/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=300
`,
);

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );

const items = registry.items
  .map(
    (item) => `      <li>
        <h2 id="${item.name}">${escape(item.title)}</h2>
        <p>${escape(item.description)}</p>
        <pre><code>npx shadcn@latest add ${namespace}/${item.name}</code></pre>
      </li>`,
  )
  .join("\n");

await Bun.write(
  resolve(dist, "index.html"),
  `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Texfolia UI</title>
    <meta name="description" content="LaTeX editor components for shadcn/ui, from Texfolia." />
    <style>
      :root {
        color-scheme: light dark;
        --background: #fff;
        --foreground: #0a0a0a;
        --muted: #f5f5f5;
        --muted-foreground: #525252;
        --border: #e5e5e5;
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --background: #0a0a0a;
          --foreground: #fafafa;
          --muted: #171717;
          --muted-foreground: #a3a3a3;
          --border: #262626;
        }
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        background: var(--background);
        color: var(--foreground);
        font: 16px/1.6 "Noto Sans", ui-sans-serif, system-ui, sans-serif;
      }
      main { max-width: 44rem; margin: 0 auto; padding: 3rem 1rem 4rem; }
      h1 { font-size: 1.75rem; line-height: 1.2; margin: 0 0 0.5rem; }
      h2 { font-size: 1.125rem; margin: 0 0 0.25rem; }
      p { margin: 0 0 0.75rem; color: var(--muted-foreground); }
      a { color: inherit; }
      ul { list-style: none; margin: 2rem 0 0; padding: 0; }
      li { border-top: 1px solid var(--border); padding: 1.5rem 0; }
      pre {
        margin: 0;
        overflow-x: auto;
        padding: 0.75rem 1rem;
        border: 1px solid var(--border);
        border-radius: 0.5rem;
        background: var(--muted);
        font: 0.875rem/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      section { margin-top: 2rem; }
    </style>
  </head>
  <body>
    <main>
      <h1>Texfolia UI</h1>
      <p>
        LaTeX editor components for <a href="https://ui.shadcn.com">shadcn/ui</a>, from the
        <a href="https://texfolia.com">Texfolia</a> editor. The CLI copies their source into
        your project. MIT licensed.
      </p>
      <section>
        <h2>Set up</h2>
        <p>Add the registry to your <code>components.json</code>:</p>
        <pre><code>{
  "registries": {
    "${namespace}": "${url}"
  }
}</code></pre>
      </section>
      <ul>
${items}
      </ul>
    </main>
  </body>
</html>
`,
);

console.info(`Built ${registry.items.length} items into ${dist}`);
