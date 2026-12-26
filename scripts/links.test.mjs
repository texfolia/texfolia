import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import GithubSlugger from "github-slugger";

const root = resolve(import.meta.dir, "..");
const docs = resolve(root, "apps/docs/content/docs");

/** The page that a docs path such as `/projects/` shows, if there is one. */
function docsPage(path) {
  const page = path.replace(/^\/+|\/+$/g, "");
  const names = page ? [page, `${page}/index`] : ["index"];
  // Folders named in parentheses group pages without adding to their URL.
  return [docs, resolve(docs, "(guide)")]
    .flatMap((folder) =>
      names.flatMap((name) => [
        resolve(folder, `${name}.md`),
        resolve(folder, `${name}.mdx`),
      ]),
    )
    .find((file) => existsSync(file));
}

const pages = new Map();
/** A Markdown file's links, and the fragments that reach its headings and anchors. */
function readPage(path) {
  let page = pages.get(path);
  if (page) return page;
  page = { links: [], fragments: new Set(["_top"]) };
  pages.set(path, page);
  const slugger = new GithubSlugger();
  const text = Bun.markdown.render(
    readFileSync(path, "utf8").replace(/^---\n[\s\S]*?\n---\n/, ""),
    {
      code: () => "",
      heading(heading) {
        page.fragments.add(slugger.slug(heading.replace(/<[^>]+>/g, "")));
        return heading;
      },
      link(label, { href }) {
        page.links.push(href);
        return label;
      },
    },
  );
  for (const [, id] of text.matchAll(/\sid="([^"]+)"/g)) page.fragments.add(id);
  return page;
}

test("Markdown links point to files and headings that exist", () => {
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter(
      (file) =>
        /\.mdx?$/.test(file) &&
        !file.startsWith(".agents/") &&
        existsSync(resolve(root, file)),
    );
  const broken = [];
  for (const file of files) {
    const source = resolve(root, file);
    for (const link of readPage(source).links) {
      if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(link)) continue;
      const [address, fragment] = link.split("#");
      const path = decodeURIComponent(address.split("?")[0]);
      const target = !path
        ? source
        : path.startsWith("/")
          ? source.startsWith(docs)
            ? docsPage(path)
            : resolve(root, `.${path}`)
          : resolve(dirname(source), path);
      if (
        !target ||
        !existsSync(target) ||
        (fragment &&
          /\.mdx?$/.test(target) &&
          !readPage(target).fragments.has(decodeURIComponent(fragment)))
      )
        broken.push(`${file}: ${link}`);
    }
  }
  expect(broken).toEqual([]);
});
