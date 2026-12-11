// Compiles each starter in a TeX Live container and saves its first page as
// starters/<id>/preview.png. Needs Docker. Run `bun run templates:generate` afterwards.
//
//   bun run templates:previews [id...]
//   TEXLIVE_IMAGE=texlive/texlive:latest-medium bun run templates:previews
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readStarters, startersDir } from "./starters";

const image = process.env.TEXLIVE_IMAGE ?? "texlive/texlive:latest-medium";
const engines: Record<string, string> = {
  pdflatex: "-pdf",
  xelatex: "-xelatex",
  lualatex: "-lualatex",
};
// About 800 px across a letter page and 600 px across a 16:9 Beamer slide.
const dpi = 96;

const only = new Set(process.argv.slice(2));
const uid = `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;

for (const starter of await readStarters()) {
  if (only.size && !only.has(starter.id)) continue;
  const config = starter.files.find((file) => file.path === "texfolia.toml");
  const compile = (config ? Bun.TOML.parse(config.content) : {}) as {
    compile?: { main?: string; engine?: string };
  };
  const main = compile.compile?.main ?? "main.tex";
  const engine = engines[compile.compile?.engine ?? "pdflatex"] ?? "-pdf";
  const work = await mkdtemp(join(tmpdir(), `texfolia-starter-${starter.id}-`));
  try {
    await cp(join(startersDir, starter.id, "files"), work, { recursive: true });
    const pdf = main.replace(/\.tex$/, ".pdf");
    const script = [
      `latexmk ${engine} -interaction=nonstopmode -halt-on-error ${main}`,
      `gs -q -dSAFER -dBATCH -dNOPAUSE -sDEVICE=png16m -r${dpi * 2} -dDownScaleFactor=2 -dTextAlphaBits=4 -dGraphicsAlphaBits=4 -dFirstPage=1 -dLastPage=1 -sOutputFile=preview.png ${pdf}`,
    ].join(" && ");
    const run = Bun.spawnSync(
      [
        "docker",
        "run",
        "--rm",
        "-u",
        uid,
        "-v",
        `${work}:/work`,
        "-w",
        "/work",
        image,
        "sh",
        "-c",
        script,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    if (run.exitCode !== 0) {
      console.error(run.stdout.toString(), run.stderr.toString());
      throw new Error(`${starter.id} did not compile in ${image}`);
    }
    await Bun.write(
      join(startersDir, starter.id, "preview.png"),
      Bun.file(join(work, "preview.png")),
    );
    console.log(`Rendered ${starter.id}`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
