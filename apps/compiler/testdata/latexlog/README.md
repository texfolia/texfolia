# Log parser test data

The data behind the tests of [`internal/latexlog`](../../internal/latexlog), the
compiler's parser for TeX, BibTeX and Biber output.

| Path                                | What it is                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| `fixtures/<name>/`                  | A small document (`main.tex`, `refs.bib`) and its real TeX Live logs in `transcripts/` |
| `large/<name>/`                     | Gzipped logs of generated theses and a document with thousands of bad boxes            |
| `golden/`                           | The diagnostics the parser must give for each transcript (see below)                   |
| `generate-fixtures.sh`              | Compiles `fixtures/` with the compiler image and saves `transcripts/`                  |
| `documents.ts`, `generate-large.sh` | Write the sources of `large/` and compile them with the compiler image                 |

Never add logs from real users' documents: they contain document text.

## Golden files

Each file in `golden/` lists, for one fixture or large document, its project
files and cases. A case names the log files it is made of, whether hints are on,
and the diagnostics expected. Several files are joined as the compiler joins
latexmk's output and `main.log`: each trimmed, one line apart. `go test` checks
every case, in `TestGolden`.

They began as the output of the TypeScript parser (`@texfolia/latex-log`, removed
in NAT-521) on every transcript here. So the Go parser gives the
same diagnostics as that parser did, and the golden files change only on
purpose. Two changes were made on purpose:

- **Biber's messages from latexmk.** latexmk prints them as
  `Biber error: [<pid>] Utils.pm:479> ERROR - <message>`, which the TypeScript
  pattern did not accept, so Biber's syntax errors never became diagnostics.
  The `thesis-biber` logs gained the 22 warnings Biber printed, and the
  `biber` and `bibtex` fixtures gained `<engine>.console+log` cases: latexmk's
  output with `main.log`, as the compiler parses them.
- **The `.bib` file of such an error.** Biber parses a copy of its data source
  under a hashed name and doesn't say which, and latexmk doesn't print Biber's
  "Found BibTeX data source". When latexmk's "Sources for biber" lists one
  `.bib` file, that's the file.

To change what the parser gives, change the code, run

```sh
go test ./internal/latexlog -run TestGolden -update
```

and read what changed in `golden/`: only the cases you meant to change may
differ. The large files are gzipped, which git can't diff, so compare them
decompressed: `zcat golden/<name>.json.gz | jq`.

## Transcripts

`generate-fixtures.sh` and `generate-large.sh` need Docker and the compiler
image (`docker build -f apps/compiler/Dockerfile -t texfolia-compiler:latest .`).
Regenerating transcripts changes what the parser sees, so the golden files may
need `-update` after, and a TeX Live release changes some messages. The
transcripts here are from TeX Live 2025 (the fixtures' console logs) and 2026
(the rest).
