// Which unit test files a change can reach, through the runtime import graph.
// Runs under Bun: it parses with Bun.Transpiler and needs no node_modules, so
// the selection job can run before dependencies are installed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

export const testFile = /(^|\/)[^/]+[._](test|spec)\.[cm]?[jt]sx?$/;
const moduleFile = /\.[cm]?[jt]sx?$/;
const extensions = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
];
const loaders = {
  ".ts": "ts",
  ".mts": "ts",
  ".cts": "ts",
  ".tsx": "tsx",
  ".jsx": "jsx",
};

/** Unit test files Bun runs from the repository root. */
export function isUnitTest(path) {
  return testFile.test(path) && !path.startsWith(".agents/");
}

function parseJsonc(text) {
  // Drop comments and trailing commas outside strings.
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"')
        end += text[end] === "\\" ? 2 : 1;
      out += text.slice(i, end + 1);
      i = end;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (char === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else out += char;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

export class Repository {
  constructor(root, files) {
    this.root = root;
    this.files = new Set(
      files ??
        execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
          .split("\0")
          .filter(Boolean),
    );
    this.workspaces = this.#readWorkspaces();
    this.byName = new Map(this.workspaces.map((w) => [w.name, w]));
  }

  read(path) {
    return readFileSync(join(this.root, path), "utf8");
  }

  #readWorkspaces() {
    if (!this.files.has("package.json")) return [];
    const globs = JSON.parse(this.read("package.json")).workspaces ?? [];
    const prefixes = globs.map((glob) => glob.replace(/\*$/, ""));
    return [...this.files]
      .filter((path) => {
        const dir = posix.dirname(path);
        return (
          path.endsWith("/package.json") &&
          prefixes.some(
            (prefix) =>
              dir.startsWith(prefix) && !dir.slice(prefix.length).includes("/"),
          )
        );
      })
      .map((path) => {
        const dir = posix.dirname(path);
        const manifest = JSON.parse(this.read(path));
        let paths = {};
        if (this.files.has(`${dir}/tsconfig.json`))
          paths =
            parseJsonc(this.read(`${dir}/tsconfig.json`)).compilerOptions
              ?.paths ?? {};
        return {
          dir,
          name: manifest.name,
          manifest,
          paths,
          dependencies: Object.keys({
            ...manifest.dependencies,
            ...manifest.devDependencies,
            ...manifest.peerDependencies,
          }),
        };
      });
  }

  /** The workspace that owns a path, if any. */
  workspaceOf(path) {
    return this.workspaces.find((w) => path.startsWith(`${w.dir}/`));
  }

  /** Workspaces that depend on the named ones, directly or transitively. */
  dependents(names) {
    const found = new Set(names);
    let grew = true;
    while (grew) {
      grew = false;
      for (const w of this.workspaces)
        if (!found.has(w.name) && w.dependencies.some((d) => found.has(d))) {
          found.add(w.name);
          grew = true;
        }
    }
    return found;
  }

  #file(base) {
    const candidates = [base];
    if (/\.[cm]?js$/.test(base))
      candidates.push(
        base.replace(/\.([cm]?)js$/, ".$1ts"),
        base.replace(/\.js$/, ".tsx"),
      );
    candidates.push(
      ...extensions.map((ext) => base + ext),
      ...extensions.map((ext) => `${base}/index${ext}`),
    );
    return candidates.find((path) => this.files.has(path));
  }

  #exportTarget(target) {
    if (typeof target === "string") return target;
    if (!target || typeof target !== "object") return undefined;
    for (const condition of [
      "@texfolia/source",
      "bun",
      "import",
      "default",
      "types",
    ])
      if (condition in target) return this.#exportTarget(target[condition]);
    return undefined;
  }

  #fromPackage(workspace, subpath) {
    const exports = workspace.manifest.exports;
    if (!exports)
      return this.#file(
        posix.join(
          workspace.dir,
          subpath === "." ? (workspace.manifest.main ?? "index") : subpath,
        ),
      );
    const map =
      typeof exports === "string" ||
      !Object.keys(exports).some((key) => key.startsWith("."))
        ? { ".": exports }
        : exports;
    let target = this.#exportTarget(map[subpath]);
    if (!target)
      for (const [key, value] of Object.entries(map)) {
        const star = key.indexOf("*");
        if (
          star === -1 ||
          !subpath.startsWith(key.slice(0, star)) ||
          !subpath.endsWith(key.slice(star + 1))
        )
          continue;
        const match = subpath.slice(
          star,
          subpath.length - (key.length - star - 1),
        );
        target = this.#exportTarget(value)?.replace("*", match);
        break;
      }
    return target && this.#file(posix.join(workspace.dir, target));
  }

  /** Resolves an import to a tracked file, or undefined for packages outside the repository. */
  resolve(specifier, from) {
    const spec = specifier[0] + specifier.slice(1).replace(/[?#].*$/, "");
    if (spec.startsWith("."))
      return this.#file(posix.join(posix.dirname(from), spec));
    const owner = this.workspaceOf(from);
    for (const [pattern, [replacement] = []] of Object.entries(
      owner?.paths ?? {},
    )) {
      const prefix = pattern.replace(/\*$/, "");
      if (
        replacement &&
        (pattern.endsWith("*") ? spec.startsWith(prefix) : spec === pattern)
      )
        return this.#file(
          posix.join(
            owner.dir,
            replacement.replace("*", spec.slice(prefix.length)),
          ),
        );
    }
    const parts = spec.split("/");
    const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
    const workspace = this.byName.get(name);
    if (!workspace) return undefined;
    return this.#fromPackage(workspace, `.${spec.slice(name.length)}`);
  }

  /** Files a module loads at runtime, including workers it starts by URL. */
  imports(path) {
    const ext = posix.extname(path);
    if (!moduleFile.test(path)) return [];
    let code;
    try {
      code = this.read(path);
    } catch {
      return [];
    }
    let specifiers = [];
    try {
      specifiers = new Bun.Transpiler({ loader: loaders[ext] ?? "js" })
        .scanImports(code)
        .map(({ path: specifier }) => specifier);
    } catch {
      // A file Bun can't parse still names its imports in plain text.
      specifiers = [
        ...code.matchAll(/(?:from|import\s*\(?)\s*["']([^"']+)["']/g),
      ].map((m) => m[1]);
    }
    for (const match of code.matchAll(
      /new URL\(\s*["'](\.[^"']+)["']\s*,\s*import\.meta\.url/g,
    ))
      specifiers.push(match[1]);
    return specifiers.flatMap(
      (specifier) => this.resolve(specifier, path) ?? [],
    );
  }

  /** Maps every module reachable from a unit test to the modules that import it. */
  importers() {
    if (this.importersCache) return this.importersCache;
    const importers = new Map();
    const seen = new Set();
    const queue = [...this.files].filter(isUnitTest);
    while (queue.length) {
      const path = queue.pop();
      if (seen.has(path)) continue;
      seen.add(path);
      for (const dependency of this.imports(path)) {
        if (!importers.has(dependency)) importers.set(dependency, new Set());
        importers.get(dependency).add(path);
        queue.push(dependency);
      }
    }
    this.reachable = seen;
    this.importersCache = importers;
    return importers;
  }

  /** Unit test files a set of changed paths can affect. */
  testsReaching(paths) {
    const importers = this.importers();
    const tests = new Set();
    const wholeWorkspaces = new Set();
    const visit = (start) => {
      const queue = [start];
      const seen = new Set();
      while (queue.length) {
        const path = queue.pop();
        if (seen.has(path)) continue;
        seen.add(path);
        if (isUnitTest(path) && this.files.has(path)) tests.add(path);
        for (const importer of importers.get(path) ?? []) queue.push(importer);
      }
    };
    for (const path of paths) {
      if (this.reachable.has(path) || isUnitTest(path)) {
        visit(path);
        continue;
      }
      const workspace = this.workspaceOf(path);
      // A module no test imports can't change a test's result. Anything else
      // (fixtures, data read from disk, manifests) reaches its whole
      // workspace, and a manifest reaches the workspaces that depend on it.
      if (moduleFile.test(path) && !path.endsWith(".d.ts")) continue;
      if (!workspace) continue;
      wholeWorkspaces.add(workspace.name);
      if (
        /(^|\/)(package|tsconfig[^/]*)\.json$/.test(
          path.slice(workspace.dir.length),
        )
      )
        for (const name of this.dependents([workspace.name]))
          wholeWorkspaces.add(name);
    }
    for (const name of wholeWorkspaces) {
      const { dir } = this.byName.get(name);
      for (const path of this.files)
        if (path.startsWith(`${dir}/`) && isUnitTest(path)) tests.add(path);
    }
    return [...tests].sort();
  }

  allTests() {
    return [...this.files].filter(isUnitTest).sort();
  }
}

export function repositoryAt(root) {
  return new Repository(
    root ?? join(dirname(new URL(import.meta.url).pathname), ".."),
  );
}
