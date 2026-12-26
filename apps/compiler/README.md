# Compiler

The compile service. One Go program reads a saved project from the app's
sources bucket, compiles it, and saves the PDF, SyncTeX data and
logs to the artifacts bucket. It runs latexmk with TeX Live
2025 for pdfLaTeX, XeLaTeX or LuaLaTeX, whichever the project chose. The web app owns
build history.

The service is a container image. It runs anywhere Docker does, and the web app
reaches it at `COMPILER_URL` with a bearer `COMPILER_TOKEN`.

## Develop

From the repository root, run:

```sh
bun turbo run compiler
```

Compose starts the compiler at `http://localhost:8080` alongside MinIO. The local image builds the Go binary and uses the TeX tools already
installed in `texlive/texlive:latest-medium`. The production image installs
full TeX Live, so a document that compiles in production can still miss a
package locally. Compose uses `apps/compiler/.env.example` for defaults and reads
`apps/compiler/.env` for overrides such as the compiler token.

As on Cloud Run, the compile directory is a 2 GiB in-memory filesystem, the
container's memory is capped at 8 GiB, and tini runs as PID 1 to reap the
processes that a stopped compile leaves behind.

To rebuild after editing compiler code, run `docker compose up --build --wait compiler`.

## Commands

Turbo runs this module through `go.work`. Run them from the repository root.

| Command                                                                 | What it does                                    |
| ----------------------------------------------------------------------- | ----------------------------------------------- |
| `docker compose up --wait`                                              | Start local infrastructure and run the compiler |
| `docker build -f apps/compiler/Dockerfile -t texfolia-compiler:local .` | Build the production compiler image             |
| `bun run test --filter=compiler`                                        | `go test -race`, with a stand-in for latexmk    |
| `bun run lint --filter=compiler`                                        | `go vet`                                        |
| `bun run build --filter=compiler`                                       | Build the binary                                |
| `bun run format:check --filter=compiler`                                | Fail on any `gofmt` difference                  |

The compiler targets Linux. Its race tests require Linux and a C compiler.
On other hosts, run them in Docker from the repository root. The init process
reaps the child processes started by the sandbox tests.

```sh
docker run --rm --init -v "$PWD/apps/compiler:/src:ro" -w /src golang:1.26 go test -race ./...
```

With the production image running, the integration tests compile real documents
with every engine and exercise process and file isolation:

```sh
go test -tags integration -run Integration -count=1 .
```

They save each project to MinIO and list its sources in every job, as the app
does. Start MinIO with `docker compose up --wait storage`. The tests read
`COMPILER_URL`, `COMPILER_TOKEN`, the `S3_*` settings, `SOURCES_BUCKET` and
`ARTIFACTS_BUCKET`, and default to the local ones in `.env.example`.

## Configuration

The image sets `HOST`, `PORT`, `COMPILE_DIR` and `COMPILE_SANDBOX`, so
`.env.example` leaves them out.

| Variable                                   | Default                      | Meaning                                                                                |
| ------------------------------------------ | ---------------------------- | -------------------------------------------------------------------------------------- |
| `COMPILER_TOKEN`                           | required                     | Bearer token every compile and cancel must carry                                       |
| `HOST`, `PORT`                             | `127.0.0.1`, `8080`          | Where to listen; the image sets `HOST=0.0.0.0`                                         |
| `COMPILE_SLOTS`                            | CPU count                    | Compiles that run at once                                                              |
| `COMPILE_MAX_QUEUED`                       | `100`                        | Compiles that may wait before the service answers saturated                            |
| `COMPILE_QUEUE_TIMEOUT_MS`                 | `120000`                     | How long a compile waits for a slot                                                    |
| `COMPILE_DIR`                              | `$TMPDIR/texfolia-compiler`  | Where slots keep sources                                                               |
| `COMPILE_SANDBOX`                          | `none`; the image sets `uid` | `uid` runs each slot's TeX as its own account                                          |
| `COMPILE_UID_BASE`                         | `20000`                      | Slot _n_ runs as account `COMPILE_UID_BASE + n`                                        |
| `S3_ENDPOINT`, `S3_REGION`                 | required                     | S3 API URL and region; R2 uses `https://<account>.r2.cloudflarestorage.com` and `auto` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | required                     | Credentials for that API                                                               |
| `S3_FORCE_PATH_STYLE`                      | `false`                      | `true` for MinIO, which does not serve bucket subdomains locally                       |
| `S3_CREATE_BUCKETS`                        | `false`                      | Creates missing buckets at startup, for a fresh MinIO volume                           |
| `SOURCES_BUCKET`                           | `texfolia-sources`           | Where the app saves sources                                                            |
| `ARTIFACTS_BUCKET`                         | `texfolia-compilations`      | Where outputs and build caches go                                                      |

## How a compile runs

1. `POST /compile` carries the options in headers and a JSON job in the body.
   The job names the build's workspace, engine, and main file. It includes
   saved sources with their object keys and sizes. Projects can contain up to
   1,000 files and must be smaller than 10 MiB. The protocol is in
   [`compile.ts`](../web/src/lib/server/compile.ts) on the web side.
2. The scheduler gives the compile a slot. It prefers the slot that already
   holds this project's sources, then an empty one, then the one used longest ago.
   Waiting compiles go by priority, then age.
3. The slot downloads from the sources bucket each listed source it does not
   hold yet, by content hash. A key must sit under the project's own prefix. Unless the
   build is clean, it restores the engine's last build cache from
   `projects/<project>/caches/<engine>.tar.zst` in the artifacts bucket.
4. latexmk runs from the main file's directory with `-norc`, shell escape off, and
   kpathsea's `openout_any` set to paranoid, so TeX writes only inside the
   project. Reads keep TeX Live's default, because luaotfload opens absolute
   paths. It runs as the slot's account with limits on memory, file size and
   processes, and that account is what keeps other projects out of reach.
   `max_print_line` is raised so the log does not wrap at 79 columns, which
   keeps file paths and messages whole for the log parser. When the job sets
   `sourceDateEpoch`, TeX gets it as `SOURCE_DATE_EPOCH` (without
   `FORCE_SOURCE_DATE`, so `\today` still reads the clock): the PDF's dates
   and pdfTeX's `/ID` stop changing between runs, and a convergence pass that
   changes nothing makes the same bytes as its preview.
5. When it ends, every process of that account is killed. The service reads the
   outputs through `os.Root`, so a link TeX made cannot point it elsewhere.
   It parses `main.log` and latexmk's output with
   [`internal/latexlog`](internal/latexlog) (a few milliseconds), after failed and
   timed-out builds too. The result carries the diagnostics: up to 1,000, errors
   first, with the rest counted by kind, and each file named as the project does.
   The log it returns is cut to 512 KiB, keeping its head and tail; the saved
   `main.log` is whole.
6. The response streams the PDF as soon as TeX exits and its outputs are
   listed (stat calls only, so an output limit is still a clean error), while
   the service parses the log. Every output is saved under
   `projects/<project>/builds/<compile ID>/` in the artifacts bucket.
   `result.json` follows the PDF once the PDF, log and SyncTeX are saved. It
   lists every output by key and carries the compile's timing and the PDF's
   SHA-256, hashed as it streamed.
7. The slot is released next, with the build's auxiliary outputs in memory, so
   the project's next compile finds it warm. Only then are the auxiliary
   outputs, the next build cache (in place of the last) and any new preamble
   format saved. Caches of one project save in build order, and an older one
   never lands over a newer.

`DELETE /compilations/{id}` stops a compile, waiting or running. `POST /prewarm`
accepts `{ "projectId", "engine", "mainFile", "sources" }` and performs best-effort slot hydration
(downloading missing blobs and unpacking the engine cache without running TeX,
queuing, or evicting another project's warm slot). `GET /health` needs no token
and fails when the disk is nearly full.

A slot keeps one project's sources, cache, and run directory between compiles
and wipes them before it serves another. On warm affinity hits with the same
engine, `prepare` diffs only changed/deleted source hard-links in place and
preserves `out/` directly instead of tearing down and re-chowning the workspace.
A document error keeps the source links too, and puts `out/` back to the last
good build's cache; a timeout or a sandbox failure rebuilds everything.
Storage holds what a saved compile needs to run on a cold instance.
[`cloud-run.yaml`](cloud-run.yaml) enables
`run.googleapis.com/sessionAffinity: "true"` and the web app sends
`X-Compile-Affinity` (plus Cloud Run's `GAESA` cookie, kept in the project's
`ProjectBuilds` Durable Object so it survives hibernation, and consistent-hash
routing across comma-separated `COMPILER_URL`s) so repeat builds land on the
same warm instance.

## Deploy to Cloud Run

[`cloud-run.yaml`](cloud-run.yaml) describes the service. Replace its
placeholders before you deploy.

1. Pull the TeX Live base. CI builds the `texlive-production` stage on `main`
   and publishes it to GHCR. Its tag is a hash of the stage,
   `texlive.profile` and `testdata/`, and
   [`scripts/texlive-base-tag.sh`](scripts/texlive-base-tag.sh) prints it.

   ```sh
   base=ghcr.io/texfolia/texfolia-texlive:$(apps/compiler/scripts/texlive-base-tag.sh)
   docker pull "$base"
   ```

   A GHCR package starts private. To let machines pull it without
   `docker login`, the package's owner sets its visibility to public once, in
   the package settings on GitHub. To build the base by hand instead, run
   `docker build -f apps/compiler/Dockerfile --target texlive-production -t "$base" .`
   and pass `TEXLIVE_BASE="$base"` in the next step.

2. Build the service on that base and push it to Artifact Registry. Cloud Run
   cannot pull from GHCR. The build skips the `texlive-production` stage, and
   after the first push, a deploy uploads only the layers with tini and the
   binary.

   ```sh
   image=REGION-docker.pkg.dev/PROJECT_ID/texfolia/compiler:$(git rev-parse --short HEAD)
   docker build -f apps/compiler/Dockerfile \
   	--build-arg TEXLIVE_BASE="$(docker inspect --format '{{index .RepoDigests 0}}' "$base")" \
   	-t "$image" .
   docker push "$image"
   ```

3. Put `$image` in `cloud-run.yaml`, then deploy it:

   ```sh
   gcloud run services replace apps/compiler/cloud-run.yaml
   ```

Deploy the compiler before the web Worker. The compiler refuses a job with a
field it does not know, so a Worker that sends a new field needs a compiler
that reads it. A compiler that requires a new field breaks only the older
Worker's prewarms until the Worker deploys: a prewarm is best effort, and every
older Worker's compile of up to 200 files already lists its sources.

The service runs as its own service account. Give that account no project
roles. It needs `roles/secretmanager.secretAccessor` on the three secrets the
manifest names, and nothing else. The web app authenticates with
`COMPILER_TOKEN`, so the service must allow unauthenticated invocation
(`roles/run.invoker` for `allUsers`).

The request timeout is 660 seconds. A compile can wait 120 seconds for a slot,
60 to receive the request, 300 to compile, 15 to render the preview, and 150 to
send the response, 645 seconds in all. Each instance takes 4 compiles, one per
slot, so Cloud Run starts another instance instead of queuing a fifth.

Instances scale to zero, so the first compile after an idle period waits for a
cold start that pulls the 7 GB image. Set `minScale` to `1` to keep one
instance warm, which Cloud Run bills while it idles.

Cloud Run keeps the container's writable layer in memory and gives it no fixed
size. The compile directory is therefore an in-memory volume capped at 2 GiB,
so `/health` reports a real free size. The volume counts against the 8 GiB
memory limit.

## Security

Each slot's directory is readable only by that slot's account. Retained sources
belong to the service and are read-only to TeX. Biber and LuaTeX can still run
code a document controls. In `uid` mode the account isolates each slot's files,
and a Linux seccomp filter blocks socket creation in TeX subprocesses. The
compiler service can still reach its storage buckets.

## Layout

```text
*.go              The service, in one package
*_test.go         Unit tests; integration_test.go needs the image
Dockerfile        Debian, TeX Live from texlive.profile, Poppler, Ghostscript, tini, the binary
cloud-run.yaml    The Cloud Run service
texlive.profile   scheme-full without TeXworks, for the production image
scripts/          texlive-base-tag.sh prints the TeX Live base image's tag
testdata/         The document that warms font caches while the image builds
```

The app's side of a build is in `apps/web/src/lib/builds`.
