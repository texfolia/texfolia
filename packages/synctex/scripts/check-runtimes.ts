// Runs the same searches in every JavaScript runtime this machine has (Bun,
// Node, Deno, Cloudflare's workerd and Chromium) on the built library, and
// checks that they all give Bun's answers. Runtimes that aren't installed are
// skipped. Node and Deno are found on PATH, or set NODE or DENO.
//
//   bun scripts/check-runtimes.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const work = await mkdtemp(join(tmpdir(), "synctex-runtimes-"));

const built = await Bun.build({
  entrypoints: [`${root}src/index.ts`],
  target: "browser",
  format: "esm",
});
if (!built.success) throw new AggregateError(built.logs, "Build failed");
const library = await built.outputs[0]!.text();

// A module that reads a fixture gzip-compressed and plain, searches both,
// and returns what it found. The fixture is inlined, so it needs no file
// system.
const fixture = await Bun.file(
  `${root}test/fixtures/project/generated/pdflatex.synctex.gz`,
).bytes();
const smoke = `${library}
const gzip = Uint8Array.from(atob(${JSON.stringify(fixture.toBase64())}), (c) => c.charCodeAt(0));
export async function run() {
  const prefix = "/tmp/synctex-fixture/source/./";
  const resolveInput = (path) =>
    path.startsWith(prefix) ? path.slice(prefix.length) : undefined;
  const plain = new Uint8Array(
    await new Response(
      new Blob([gzip]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  const answers = [];
  for (const synctex of [
    await readSyncTex(gzip, { resolveInput }),
    await readSyncTex(new Response(plain), { resolveInput }),
    parseSyncTex(new TextDecoder().decode(plain), { resolveInput }),
  ])
    answers.push({
      files: synctex.files,
      pages: synctex.pages,
      size: synctex.size,
      forward: synctex.files.flatMap((path) =>
        Array.from({ length: 30 }, (_, line) => synctex.forward(path, line + 1)),
      ),
      inverse: synctex.pages.flatMap((page) =>
        Array.from({ length: 50 }, (_, i) =>
          synctex.inverse(page, 60 + (i % 10) * 50, 60 + Math.floor(i / 10) * 140),
        ),
      ),
    });
  return JSON.stringify(answers);
}
`;
await Bun.write(`${work}/smoke.mjs`, smoke);
await Bun.write(
  `${work}/main.mjs`,
  'import { run } from "./smoke.mjs";\nconsole.log(await run());\n',
);

type Runtime = { name: string; run(): Promise<string | null> };
const command = async (args: string[]) => {
  const child = Bun.spawn(args, { cwd: work, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code) throw new Error(err.trim() || `${args[0]} exited with ${code}`);
  return out.trim();
};
const resolve = (name: string, from?: string) => {
  try {
    // oxlint-disable-next-line unicorn/prefer-module -- import.meta.resolve has no paths option.
    return require.resolve(name, {
      paths: from ? [from] : [root, `${root}../../apps/web`],
    });
  } catch {
    return null;
  }
};

const runtimes: Runtime[] = [
  {
    name: "Bun",
    run: async () => (await import(`${work}/smoke.mjs`)).run(),
  },
  {
    name: "Node",
    run: async () => {
      const node = process.env.NODE ?? Bun.which("node");
      return node ? command([node, "main.mjs"]) : null;
    },
  },
  {
    name: "Deno",
    run: async () => {
      const deno = process.env.DENO ?? Bun.which("deno");
      return deno ? command([deno, "run", "main.mjs"]) : null;
    },
  },
  {
    name: "workerd",
    run: async () => {
      // The binary that Wrangler and Miniflare run.
      const miniflare = resolve("miniflare");
      const path = miniflare && resolve("workerd", miniflare);
      if (!path) return null;
      const workerd: string = (await import(path)).default;
      await Bun.write(
        `${work}/worker.mjs`,
        'import { run } from "./smoke.mjs";\nexport default { async fetch() { return new Response(await run()); } };\n',
      );
      const port = 40000 + Math.floor(Math.random() * 20000);
      await Bun.write(
        `${work}/config.capnp`,
        `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [(name = "main", worker = .worker)],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")],
);
const worker :Workerd.Worker = (
  modules = [
    (name = "worker.mjs", esModule = embed "worker.mjs"),
    (name = "smoke.mjs", esModule = embed "smoke.mjs"),
  ],
  compatibilityDate = "2025-01-01",
);
`,
      );
      const child = Bun.spawn([workerd, "serve", "config.capnp"], {
        cwd: work,
        stdout: "ignore",
        stderr: "ignore",
      });
      try {
        for (let tries = 0; tries < 100; tries++) {
          const response = await fetch(`http://127.0.0.1:${port}/`).catch(
            () => null,
          );
          if (response) return await response.text();
          await Bun.sleep(100);
        }
        throw new Error("workerd did not start");
      } finally {
        child.kill();
      }
    },
  },
  {
    name: "Chromium",
    run: async () => {
      const path = resolve("playwright");
      if (!path) return null;
      const { chromium } = await import(path);
      const browser = await chromium.launch().catch(() => null);
      if (!browser) return null;
      try {
        const page = await browser.newPage();
        // Pages from a file: URL can't import modules, so evaluate the
        // module's source as a blob instead.
        return await page.evaluate(async (source: string) => {
          const url = URL.createObjectURL(
            new Blob([source], { type: "text/javascript" }),
          );
          return (await import(url)).run();
        }, smoke);
      } finally {
        await browser.close();
      }
    },
  },
];

let expected: string | null = null;
let failed = false;
for (const runtime of runtimes) {
  let result: string | null;
  try {
    result = await runtime.run();
  } catch (error) {
    console.log(`${runtime.name}: failed: ${(error as Error).message}`);
    failed = true;
    continue;
  }
  if (result === null) {
    console.log(`${runtime.name}: not installed, skipped`);
    continue;
  }
  expected ??= result;
  const same = result === expected;
  console.log(
    `${runtime.name}: ${same ? "same answers" : "DIFFERENT answers"}`,
  );
  failed ||= !same;
}
await rm(work, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
