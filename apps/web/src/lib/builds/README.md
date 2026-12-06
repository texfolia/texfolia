# Project builds

Everything the product decides about a compile: who may start one, what it
contains, where its result lives, and who hears about it. The Go compiler
(`apps/compiler`) only turns sources into artifacts. This feature calls it at
`COMPILER_URL` through the wire in `@texfolia/contracts/compiler`, with the
project's engine in the manifest.

| Module                      | Contents                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `client.ts`                 | `buildsFor`, `connectBuilds`, `previewBuild` and the change notices, the only way other features reach a project's builds |
| `project-builds.server.ts`  | The `ProjectBuilds` and `CompileUsage` Durable Objects, their RPC methods, and the queue consumer                         |
| `submission.ts`             | `submitBuild`: admission, then handing a submission to the coordinator                                                    |
| `build-input.ts`            | What a build compiles (engine, main file, saved version) and its digest                                                   |
| `job-persistence.server.ts` | The `project_job` row: reservation, preview timing, and reconciliation with the coordinator                               |
| `coordinator.ts`            | `ProjectCoordinatorCore`: revisions, 300 ms debounce, cancellation, retries, publication, and retention                   |
| `compiler.ts`               | Runs a build on the compiler: requests, cache archives, cancellation, and per-plan priority                               |
| `artifacts.ts`              | The names a build's PDF and log have, from its main file                                                                  |
| `live-pdf.ts`               | The PDF of a running build, replayed from its first byte to every viewer, however late it joins                           |
| `live-object.server.ts`     | `LiveProject`: hibernatable viewer sockets, guarded streams, and access revocation                                        |
| `live-access.ts`            | Cached viewer access, and the check before each delivery                                                                  |
| `limits.ts`                 | Plan timeouts, rolling fair use, and submission admission                                                                 |
| `queues.ts`                 | The Pro and Free overflow lanes, the dead-letter queue, and background work (queued email and AI usage reconciliation)    |
| `storage.ts`                | Build artifacts in `BUILD_ARTIFACTS`, and `readBuildFile` for finished outputs the Worker serves itself                   |

## Sources

A build names the project, its engine, its main file, and the version of the
saved sources it was asked for. The compiler reads the saved sources from
Postgres and the sources bucket itself, so a build uploads nothing.

## Logs and diagnostics

The compiler reads each build's whole log, failed and timed-out builds too, and
returns the diagnostics (`@texfolia/contracts`'s `Diagnostic`): up to 1,000,
errors first, with the files named as the project does, and the rest counted by
kind. It also returns the log, cut in the middle past 512 KiB; the whole log is a
saved output. The `project_job` row keeps both. A job from before the compiler
parsed logs has no diagnostics, which is not an empty list.

The coordinator's state and its snapshots, which every viewer receives, keep a
64 KiB cut of the log and, for the current and the latest build, the
diagnostics. Other builds keep neither.

## Memory

A Durable Object has 128 MB for everything it does. The compiler saves every
output to R2 itself, and only `result.json` and the running build's PDF are
buffered. The PDF (20 MiB at most) is kept once for all its viewers until the
build finishes, so a viewer whose request arrives after the first bytes, or who
reads slowly, still receives it from its first byte and then live.

## Finished outputs

Saved outputs never change. Once Postgres names a finished build's PDF
(`project_job.object_key`), `?job=<id>&artifact=pdf` and signed PDF links read it
from `BUILD_ARTIFACTS` in the Worker, after the usual access checks, without
waking the coordinator. So do `?file=<path>&version=<key>` reads, whose version
is the output's key. Only a build that Postgres has not recorded yet, and a
`?file=` read without a version, which means the latest build's output, ask the
coordinator.

## Live channel

`GET /projects/<id>/events` is a WebSocket that receives every snapshot. Requests
made for a user carry `X-Live-User`, and their socket or body ends when that user
loses access. Revocation paths call `invalidateAccess` (see
`#/lib/projects/live`); from then on nothing is sent to those users until Postgres
confirms them. Otherwise a user is checked once a minute. Pings are answered
without waking the object.

## Limits

Free and unknown plans may submit twice per ten seconds per user, run for 15
seconds, and use 180 seconds of compile time per rolling hour. Pro and Team
builds run for 300 seconds and use 600 seconds. An attempt reserves its
allowance before it starts and settles it afterwards, including failed documents
and cancellations. A failure of the compiler itself costs only the time the engine
reported. Paid builds queue ahead of Free ones for a compiler slot, and the
overflow queues run four Pro builds and one Free build at once.

A compiler failure that is not the document's fault moves the build to its
plan's overflow queue, which delivers it once, retries once, and then records a
terminal failure through the dead-letter queue.

## Checks

```sh
bun test apps/web/src/lib/builds
bun run --cwd apps/web test:compile-engine
```

The second command runs the Durable Objects in workerd against the real compiler
and TeX Live. Start the compiler first with `bun run dev:compiler`.
