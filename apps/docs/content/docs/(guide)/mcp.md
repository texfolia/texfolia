---
title: MCP clients
description: Connect Claude, Cursor, VS Code, and other MCP clients to your Texfolia projects.
---

Texfolia runs a remote [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) server. Connect an AI client to it, and the client can list your projects,
read and edit files, compile, read the build's diagnostics, fetch the PDF, and
read and add comments.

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
- **Make changes** (`projects:write`): edit, create, rename, and delete files,
  compile, and comment. Uncheck it to connect a client that can only read.

## What a client can do

A client acts as you, never as more. It sees the projects you can open, with
your role on each, and every call checks your role at that moment:

| Your role | View files, PDFs, comments | Comment | Edit and compile |
| --------- | -------------------------- | ------- | ---------------- |
| Viewer    | Yes                        | No      | No               |
| Commenter | Yes                        | Yes     | No               |
| Editor    | Yes                        | Yes     | Yes              |

Projects you opened through a share link count, with the link's role.
Organization projects follow your role in the organization, as in the app.

Changes a client makes appear for your collaborators right away, under your
name with "(MCP)" after it. Compiles count toward your plan's compile limits
exactly like compiles in the app. See [Plans and billing](/billing/).

The tools are:

| Tool                | What it does                                                               |
| ------------------- | -------------------------------------------------------------------------- |
| `list_projects`     | Lists your projects and your role on each.                                 |
| `list_files`        | Lists a project's files and folders, and marks the main document.          |
| `read_file`         | Reads a text file, up to 64 KiB.                                           |
| `search_project`    | Finds text across a project's files.                                       |
| `edit_file`         | Replaces passages in a text file.                                          |
| `create_file`       | Creates a text file and any folders on its path.                           |
| `rename_file`       | Renames or moves a file or folder.                                         |
| `delete_file`       | Deletes a file or folder.                                                  |
| `compile`           | Compiles the saved project.                                                |
| `read_compile_logs` | Reads a compile's status and its errors and warnings.                      |
| `get_pdf`           | Returns the latest successful PDF, up to 8 MiB.                            |
| `list_comments`     | Lists comment threads with their quoted text.                              |
| `add_comment`       | Replies to a thread, or starts one on a passage of a file, quoted exactly. |

## Disconnect a client

**Settings → Connections** lists the MCP apps you connected, what each can do,
and when you connected it. **Disconnect** ends an app's access right away. To use
it again, connect it again from the app.

## Limits

Each account can make 120 MCP requests a minute. A client you don't use for 30
days has to sign in again.
