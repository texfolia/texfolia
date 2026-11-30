# Compiler

The compile service. One Go program reads a saved project from the app's
database and sources bucket, compiles it, and saves the PDF, SyncTeX data and
logs to the artifacts bucket. It runs latexmk with TeX Live
2025 for pdfLaTeX, XeLaTeX or LuaLaTeX, whichever the project chose. The web app owns
build history.

The service is a container image. It runs anywhere Docker does, and the web app
reaches it at `COMPILER_URL` with a bearer `COMPILER_TOKEN`.

## Develop

From the repository root, run:

```sh
bun dev:compiler
```

Compose starts the compiler at `http://localhost:8080` alongside Postgres and
MinIO. The local image builds the Go binary and uses the TeX tools already
installed in `texlive/texlive:latest-medium`. The production image installs
full TeX Live, so a document that compiles in production can still miss a
package locally. Compose uses `apps/compiler/.env.example` for defaults and reads
`apps/compiler/.env` for overrides such as the compiler token.

`bun dev` starts the compiler with the other apps. To rebuild after editing
compiler code, run `docker compose up --build --wait compiler`.

## Commands

Turbo runs this module through `go.work`. Run them from the repository root.

| Command                                                                 | What it does                                    |
| ----------------------------------------------------------------------- | ----------------------------------------------- |
| `bun run dev:compiler`                                                  | Start local infrastructure and run the compiler |
| `docker build -f apps/compiler/Dockerfile -t texfolia-compiler:local .` | Build the production compiler image             |
| `bunx turbo run test --filter=compiler`                                 | `go test -race`, with a stand-in for latexmk    |
| `bunx turbo run lint --filter=compiler`                                 | `go vet`                                        |
| `bunx turbo run build --filter=compiler`                                | Build the binary                                |
| `bunx turbo run format:check --filter=compiler`                         | Fail on any `gofmt` difference                  |

`-race` needs a C compiler. Without one, run
`CGO_ENABLED=0 go test ./...` in this directory.

With the production image running, the integration tests compile real documents
with every engine and exercise process and file isolation:

```sh
go test -tags integration -run Integration -count=1 .
```

They save each project to Postgres and MinIO. Start those services with
`docker compose up --wait db storage` and create the buckets with
`docker compose run --rm storage-setup`. The tests read
`COMPILER_URL`, `COMPILER_TOKEN`, `DATABASE_URL`, `S3_ENDPOINT_URL_S3`,
`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `SOURCES_BUCKET` and
`ARTIFACTS_BUCKET`, and default to the local ones in `.env.example`.

## Configuration

| Variable                                   | Default                      | Meaning                                                                |
| ------------------------------------------ | ---------------------------- | ---------------------------------------------------------------------- |
| `COMPILER_TOKEN`                           | required                     | Bearer token every compile and cancel must carry                       |
| `HOST`, `PORT`                             | `127.0.0.1`, `8080`          | Where to listen; the image sets `HOST=0.0.0.0`                         |
| `COMPILE_SLOTS`                            | CPU count                    | Compiles that run at once                                              |
| `COMPILE_MAX_QUEUED`                       | `100`                        | Compiles that may wait before the service answers saturated            |
| `COMPILE_QUEUE_TIMEOUT_MS`                 | `120000`                     | How long a compile waits for a slot                                    |
| `COMPILE_DIR`                              | `$TMPDIR/texfolia-compiler`  | Where slots keep sources                                               |
| `COMPILE_SANDBOX`                          | `none`; the image sets `uid` | `uid` runs each slot's TeX as its own account                          |
| `COMPILE_UID_BASE`                         | `20000`                      | Slot _n_ runs as account `COMPILE_UID_BASE + n`                        |
| `DATABASE_URL`                             | required                     | Postgres with the app's schema: Neon, or Compose locally               |
| `S3_ENDPOINT_URL_S3`                       | required                     | The S3 API of R2 or MinIO. Existing deployments can use `S3_ENDPOINT`. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | required                     | Credentials for that S3 API                                            |
| `S3_REGION`                                | `auto`                       | `auto` for R2; MinIO's region locally                                  |
| `SOURCES_BUCKET`                           | `texfolia-sources`           | Where the app saves sources                                            |
| `ARTIFACTS_BUCKET`                         | `texfolia-compilations`      | Where outputs and build caches go                                      |

## How a compile runs

1. `POST /compile` carries the options in headers and a JSON job in the body:
   the project, its engine and its main file. The wire is in
   [`@texfolia/contracts/compiler`](../../packages/contracts/README.md).
2. The scheduler gives the compile a slot. It prefers the slot that already
   holds this project's sources, then an empty one, then the one used longest ago.
   Waiting compiles go by priority, then age.
3. The slot lists the project's saved files in Postgres and downloads from the
   sources bucket each one it does not hold yet, by content hash. Unless the
   build is clean, it restores the engine's last build cache from
   `projects/<project>/caches/<engine>.tar.zst` in the artifacts bucket.
4. latexmk runs from the main file's directory with `-norc`, shell escape off, and
   kpathsea's `openout_any` set to paranoid, so TeX writes only inside the
   project. Reads keep TeX Live's default, because luaotfload opens absolute
   paths. It runs as the slot's account with limits on memory, file size and
   processes, and that account is what keeps other projects out of reach.
5. When it ends, every process of that account is killed. The service reads the
   outputs through `os.Root`, so a link TeX made cannot point it elsewhere.
6. Every output is saved under `projects/<project>/builds/<compile ID>/` in the
   artifacts bucket, and the next build cache in place of the last. The response
   streams the PDF, then `result.json`, which lists each saved output by key and
   comes only once all of them are saved.

`DELETE /compilations/{id}` stops a compile, waiting or running. `GET /health`
needs no token and fails when the disk is nearly full.

A slot keeps one project's sources and cache between compiles and wipes them
before it serves another. Storage holds everything a compile needs, so a load
balancer in front of several instances needs no sticky sessions; landing on the
slot of the last build only saves downloads.

## Security

Each slot's directory is readable only by that slot's account. Retained sources
belong to the service and are read-only to TeX. Biber and LuaTeX can still run
code a document controls, so the account boundary, not TeX's own switches, is
what keeps projects apart. The service does not limit network access. Run it
where compiles cannot reach internal services.

## Layout

```text
*.go              The service, in one package
*_test.go         Unit tests; integration_test.go needs the image
Dockerfile        Debian, TeX Live from texlive.profile, Poppler, tini, the binary
texlive.profile   scheme-full without TeXworks, for the production image
testdata/         The document that warms font caches while the image builds
```

The app's side of a build is in [`apps/web/src/lib/builds`](../web/src/lib/builds/README.md).
