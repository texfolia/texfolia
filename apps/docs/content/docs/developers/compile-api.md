---
title: Compile API
description: Send LaTeX files to Texfolia and receive the PDF or the raw compiler log.
---

`POST https://app.texfolia.com/api/v1/compile` accepts a LaTeX project and
returns the result in the same request. It uses the compile key owner's
existing Texfolia plan and compile allowance. Requests can start a compiler
that has scaled to zero, so allow up to eight minutes for a response.

## Request

- `Authorization: Bearer <compile key>`. Create the key in
  [Settings → Compile keys](https://app.texfolia.com/settings/compile-keys).
- `Content-Type: application/json`.

| Field      | Value                                                                   |
| ---------- | ----------------------------------------------------------------------- |
| `mainFile` | Project-relative path to the main `.tex` file, also included in `files` |
| `engine`   | Optional. `pdflatex` by default, or `xelatex` or `lualatex`             |
| `files`    | Array of objects with a `path` string and base64 `content` string       |

Paths use forward slashes and can contain up to 240 UTF-8 bytes. Each path
must be unique. Absolute paths, `.` or `..` components, and the root
`out/` directory are invalid. The limit is 1,000 files and strictly less
than 10 MiB of decoded content. The JSON request has a 16 MiB limit.

```json
{
  "mainFile": "main.tex",
  "engine": "pdflatex",
  "files": [
    {
      "path": "main.tex",
      "content": "XGRvY3VtZW50Y2xhc3N7YXJ0aWNsZX0KXGJlZ2lue2RvY3VtZW50fQpIZWxsbyEKXGVuZHtkb2N1bWVudH0K"
    }
  ]
}
```

## Response

| Status | Body                                                                  |
| ------ | --------------------------------------------------------------------- |
| `200`  | PDF bytes with `Content-Type: application/pdf`                        |
| `400`  | JSON error for invalid input                                          |
| `401`  | JSON error for a missing, invalid, or revoked key                     |
| `408`  | Raw compiler log if available. The build exceeded its TeX time limit. |
| `413`  | JSON error for a request, project, or PDF that exceeds its size limit |
| `415`  | JSON error for an unsupported request content type                    |
| `422`  | Raw compiler log if available. LaTeX exited with an error.            |
| `429`  | JSON error for a plan limit, with `Retry-After` in seconds            |
| `503`  | JSON error if the compiler is unavailable                             |

JSON errors have an `error` string. Raw logs use
`Content-Type: text/plain; charset=utf-8`. They contain captured latexmk
output and the TeX transcript. Texfolia caps each console stream at 4 MiB and
the transcript at 32 MiB.
`X-Texfolia-Exit-Code` contains `0` on success or the compiler's exit code
for a LaTeX error. Timeout responses omit the exit code.
