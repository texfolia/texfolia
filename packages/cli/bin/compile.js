import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const maxFiles = 1000;
const maxSourceBytes = 10 * 1024 * 1024;
const engines = ["pdflatex", "xelatex", "lualatex"];
const generatedFile =
  /\.(?:aux|bcf|blg|fdb_latexmk|fls|log|run\.xml|synctex(?:\.gz)?)$/i;
const secretFile =
  /^(?:\.env(?:\..*)?|id_(?:rsa|ed25519)(?:\.pub)?)$|\.(?:key|p12|pfx)$/i;
const help = `Usage: texfolia compile <main.tex> [--root <directory>] [--output <file>] [--engine <name>]

Build in Texfolia using TEXFOLIA_COMPILE_KEY from the environment.
The main file is relative to --root, which defaults to the current directory.
The PDF defaults to out/<main>.pdf in the project root.
Engines: pdflatex (default), xelatex, lualatex.
`;

function ignored(file) {
  const parts = file.split("/");
  const name = parts.at(-1);
  return (
    parts[0]?.toLowerCase() === "out" ||
    parts.some((part) => part.startsWith(".") || part === "node_modules") ||
    secretFile.test(name)
  );
}

async function* walk(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const file = prefix + entry.name;
    if (ignored(file)) continue;
    if (entry.isDirectory()) {
      yield* walk(path.join(dir, entry.name), `${file}/`);
    } else if (entry.isFile() && !generatedFile.test(file)) {
      yield file;
    }
  }
}

async function* projectPaths(root) {
  const git = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd: root,
    encoding: "utf8",
  });
  if (git.status !== 0 || git.stdout.trim() !== "true") {
    if (git.error && git.error.code !== "ENOENT") throw git.error;
    yield* walk(root);
    return;
  }
  const list = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
  );
  if (list.error || list.status !== 0)
    throw new Error("Could not list project files with Git.", {
      cause: list.error,
    });
  for (const file of new Set(list.stdout.split("\0"))) {
    if (file && !ignored(file)) yield file;
  }
}

async function projectFiles(root, output) {
  let size = 0;
  const files = [];
  for await (const file of projectPaths(root)) {
    const candidate = path.join(root, file);
    if (candidate === output) continue;
    let stat;
    try {
      stat = await lstat(candidate);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
      throw error;
    }
    // Git may still list a path whose parent in the working tree is now a symlink.
    if (!stat.isFile() || (await realpath(candidate)) !== candidate) continue;
    if (files.length === maxFiles)
      throw new Error(
        "Projects can have at most 1,000 files. Set --root to the LaTeX project directory.",
      );
    if (size + stat.size >= maxSourceBytes)
      throw new Error(
        "Project files must total less than 10 MiB. Set --root to the LaTeX project directory.",
      );
    const content = await readFile(candidate);
    size += content.length;
    if (size >= maxSourceBytes)
      throw new Error("Project files must total less than 10 MiB.");
    files.push({ path: file, content: content.toString("base64") });
  }
  return files;
}

function endpoint() {
  const url = new URL(
    process.env.TEXFOLIA_API_URL || "https://app.texfolia.com",
  );
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw new Error(
      "TEXFOLIA_API_URL must be an HTTPS origin or a loopback HTTP origin.",
    );
  return new URL("/api/v1/compile", url);
}

async function savePdf(file, bytes) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), `.texfolia-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, bytes, { flag: "wx" });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

async function printFailure(response) {
  const kind = response.headers.get("content-type") ?? "";
  const retry = response.headers.get("retry-after");
  const status = `HTTP ${response.status}`;
  if (kind.startsWith("text/plain") && [408, 422].includes(response.status)) {
    const exit = response.headers.get("x-texfolia-exit-code");
    const message =
      response.status === 408
        ? "Compilation timed out"
        : "LaTeX compilation failed";
    process.stderr.write(
      `texfolia: ${message} (${status}${exit ? `, exit ${exit}` : ""}).\n`,
    );
    if (response.body) {
      for await (const chunk of response.body) process.stderr.write(chunk);
    }
    return;
  }
  const error = kind.startsWith("application/json")
    ? await response.json().catch(() => null)
    : null;
  const message =
    typeof error?.error === "string" ? error.error : "Compile request failed.";
  process.stderr.write(
    `texfolia: ${message} (${status})${retry ? ` Retry after ${retry} seconds.` : ""}\n`,
  );
}

export async function compile(args) {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        root: { type: "string", default: "." },
        output: { type: "string", short: "o" },
        engine: { type: "string", default: "pdflatex" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help) {
      process.stdout.write(help);
      return 0;
    }
    if (positionals.length !== 1 || !positionals[0].endsWith(".tex"))
      throw new Error("Pass one main .tex file. See texfolia compile --help.");
    if (!engines.includes(values.engine))
      throw new Error(`Choose one of these engines: ${engines.join(", ")}.`);
    const key = process.env.TEXFOLIA_COMPILE_KEY?.trim();
    if (!key)
      throw new Error("Set TEXFOLIA_COMPILE_KEY to your compile API key.");
    const url = endpoint();
    const root = await realpath(values.root);
    const mainFile = path
      .relative(root, path.resolve(root, positionals[0]))
      .split(path.sep)
      .join("/");
    const output = path.resolve(
      root,
      values.output ?? `out/${path.basename(mainFile, ".tex")}.pdf`,
    );
    if (!output.toLowerCase().endsWith(".pdf"))
      throw new Error("Use a .pdf file for --output.");
    const files = await projectFiles(root, output);
    if (!files.some((file) => file.path === mainFile))
      throw new Error(
        "The main document must be an included file inside the project root.",
      );

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mainFile, engine: values.engine, files }),
      redirect: "error",
      signal: AbortSignal.timeout(8 * 60 * 1000),
    });
    if (!response.ok) {
      await printFailure(response);
      return 1;
    }
    if (response.headers.get("content-type") !== "application/pdf")
      throw new Error(
        "Texfolia returned an unexpected response. Expected a PDF.",
      );
    const pdf = Buffer.from(await response.arrayBuffer());
    if (!pdf.subarray(0, 5).equals(Buffer.from("%PDF-")))
      throw new Error("Texfolia returned an invalid PDF.");
    await savePdf(output, pdf);
    process.stdout.write(`${output}\n`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`texfolia: ${message}\n`);
    return 2;
  }
}
