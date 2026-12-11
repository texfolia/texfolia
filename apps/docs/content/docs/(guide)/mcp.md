---
title: MCP clients
description: Connect Claude, Cursor, VS Code, and other MCP clients to your Texfolia projects.
---

Texfolia runs a remote [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) server. Connect an AI client to it, and the client can create projects,
list your projects, read and edit files, compile, read the build's diagnostics,
fetch the PDF, and read and add comments.

The server's address is:

```text
https://app.texfolia.com/mcp
```

## Connect a client

Add a remote (HTTP) MCP server with that address. The client opens Texfolia in
your browser, where you sign in and approve it. You don't need an API key.

- **Claude Code:** `claude mcp add --transport http texfolia https://app.texfolia.com/mcp`
- **Claude** (web and desktop): **Settings → Connectors → Add custom connector**,
  then paste the address.
- **Cursor:** add the server to `mcp.json`:

  ```json
  { "mcpServers": { "texfolia": { "url": "https://app.texfolia.com/mcp" } } }
  ```

- **VS Code:** add the server to `.vscode/mcp.json`:

  ```json
  {
    "servers": {
      "texfolia": { "type": "http", "url": "https://app.texfolia.com/mcp" }
    }
  }
  ```

Other clients that support remote MCP servers with OAuth work the same way.

## What you approve

The approval page shows the name the client gives itself, the site it's
published from, and where Texfolia sends you back. Only approve a client you
started connecting yourself. You can grant:

- **View your projects** (`projects:read`): list projects, and read files,
  compile results, PDFs, and comments. Always included.
- **Make changes** (`projects:write`): create projects; edit, create, rename,
  and delete files; compile; and comment. Uncheck it to connect a client that can only read.

## What a client can do

A client acts as you, never as more. It sees the projects you can open, with
your role on each, and every call checks your role at that moment:

| Your role | View files, PDFs, comments | Comment | Edit and compile |
| --------- | -------------------------- | ------- | ---------------- |
| Viewer    | Yes                        | No      | No               |
| Commenter | Yes                        | Yes     | No               |
| Editor    | Yes                        | Yes     | Yes              |

Projects you opened through a share link count, with the link's role.
Organization projects follow your role in the organization, as in the app. Any
member of an organization can create a project in it.

Changes a client makes appear for your collaborators right away, under your
name with "(MCP)" after it. Compiles count toward your plan's compile limits
exactly like compiles in the app. See [Plans and billing](/billing/).

The tools are:

| Tool                 | What it does                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `list_projects`      | Lists your projects and your role on each.                                                                                               |
| `list_organizations` | Lists the organizations you belong to.                                                                                                   |
| `create_project`     | Creates a project from a template, from files, or with a blank `main.tex`.                                                               |
| `list_files`         | Lists a project's files and folders, and marks the main document.                                                                        |
| `read_file`          | Reads a text file, up to 64 KiB.                                                                                                         |
| `search_project`     | Finds text across a project's files.                                                                                                     |
| `edit_file`          | Replaces passages in a text file.                                                                                                        |
| `create_file`        | Creates a text file and any folders on its path.                                                                                         |
| `write_files`        | Creates or replaces up to 100 files, text or binary, in one call.                                                                        |
| `rename_file`        | Renames or moves a file or folder.                                                                                                       |
| `delete_file`        | Deletes a file or folder.                                                                                                                |
| `compile`            | Compiles the saved project.                                                                                                              |
| `read_compile_logs`  | Reads a compile's status, its errors and warnings, and a link to the PDF (and optionally its `.synctex.gz` with `includeSynctex: true`). |
| `get_pdf`            | Returns a link to the latest successful PDF, or a given build's (and optionally its `.synctex.gz` with `includeSynctex: true`).          |
| `list_comments`      | Lists comment threads with their quoted text.                                                                                            |
| `add_comment`        | Replies to a thread, or starts one on a passage of a file, quoted exactly.                                                               |

## Compile LaTeX from an agent

An agent doesn't need a project to exist first. It can turn a `.tex` file into
a PDF in four calls:

1. `create_project` with a name and the starting files, or a built-in template
   (`article`, `two-column`, `thesis`, `slides`). Text files are sent as
   text; images and other binary files as base64 with `"encoding": "base64"`.
   The project is yours, or your organization's if you pass an
   `organizationId` from `list_organizations`. It shows on your dashboard like
   any other project.
2. `write_files` to add or change files later, many in one call. Files whose
   content hasn't changed are skipped.
3. `compile`, which returns a job ID.
4. `read_compile_logs` until the status is `succeeded` or `failed`. It
   returns each error and warning with its file and line, and, once the build
   succeeds, a link to the PDF.

Compiling the same project again is fast: Texfolia keeps the project's files
and LaTeX's auxiliary files warm on the compiler, and sends it only the files
that changed.

PDF and SyncTeX links work for 15 minutes, for anyone who has them, without
signing in. Treat a link like the file itself. Call `get_pdf` (with
`includeSynctex: true` if you need `.synctex.gz`) for a fresh one.

Agent-created projects are ordinary projects: they count toward your plan's
storage limits, and their compiles toward your compile limits. Delete them as
you would any project.

## Disconnect a client

**Settings → Connections** lists the MCP apps you connected, what each can do,
and when you connected it. **Disconnect** ends an app's access right away. To use
it again, connect it again from the app.

## Limits

Each account can make 120 MCP requests a minute. Each connected app can also
create 5 projects and start 20 compiles a minute for you. The full JSON request,
including base64 content, can be up to 4 MiB. Split batches across multiple
`write_files` calls. Upload a file that exceeds the request limit through the
web app's Files panel, within your plan's storage limits. A client you don't use
for 30 days has to sign in again.
