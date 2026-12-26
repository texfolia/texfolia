---
title: MCP clients
description: Connect Claude, Cursor, VS Code, and other MCP clients to your Texfolia projects.
---

Texfolia runs a remote [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) server. Connect an AI client to it, and the client can create projects,
list your projects, read and edit files, compile, read the build's diagnostics,
and fetch the PDF.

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

- **View your projects** (`mcp:read`): list projects, and read files, comments,
  Git changes, compile results, and PDFs. Always included.
- **Make changes** (`mcp:write`): create projects; edit, create, move, and
  delete files; comment; compile; and use Git. Uncheck it to connect a client
  that can only read, which isn't offered the tools that change anything.

## What a client can do

A client acts as you, never as more. It sees the projects you can open, with
your role on each, and every call checks your role at that moment:

| Your role | View files and PDFs | Edit and compile |
| --------- | ------------------- | ---------------- |
| Viewer    | Yes                 | No               |
| Editor    | Yes                 | Yes              |

Projects you opened through a share link count, with the link's role.
Organization projects follow your role in the organization, as in the app. Any
member of an organization can create a project in it.

A client reads and edits the same live document as the people in the editor, so
its changes appear for them right away, and it sees text nobody has compiled
yet. An edit that no longer matches the current text is refused rather than
applied over someone else's work. Compiles count toward your plan's compile limits
exactly like compiles in the app. See [Plans and billing](/billing/).

The tools are:

| Tool                                                                                                     | What it does                                                                                        |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `list_projects`                                                                                          | Lists the projects you can open.                                                                    |
| `list_organizations`                                                                                     | Lists the organizations you belong to.                                                              |
| `create_project`                                                                                         | Creates a project from files, a base64 ZIP archive, or with a blank `main.tex`.                     |
| `export_project`                                                                                         | Returns the project's files and folders as a ZIP archive.                                           |
| `list_files`, `search_files`                                                                             | List a project's files and folders, or find text in them.                                           |
| `read_file`                                                                                              | Reads a file, with the revision that `replace_file` needs. Binary files are base64.                 |
| `list_skills`                                                                                            | Finds the project's [`AGENTS.md` files and skills](/ai-assistant/#project-instructions-and-skills). |
| `edit_file`                                                                                              | Replaces passages in a text file. All of the edits apply, or none do.                               |
| `replace_file`                                                                                           | Replaces a whole file, if it hasn't changed since it was read.                                      |
| `create_file`                                                                                            | Creates a text or binary file and any folders on its path.                                          |
| `move_file`, `delete_file`                                                                               | Move, rename, or delete a file or folder.                                                           |
| `compile`                                                                                                | Compiles the project as it is now, and returns the result and log.                                  |
| `read_compile_logs`                                                                                      | Reads the log of the latest build, or of a given one.                                               |
| `get_pdf`, `get_synctex`                                                                                 | Return the files of the latest successful build.                                                    |
| `list_reviews`, `add_comment`, `suggest_change`, `reply_to_review`, `update_review`, `accept_suggestion` | Read and take part in comments and suggestions.                                                     |
| `git_status`, `git_diff`                                                                                 | Read the project's Git changes, branches, and recent commits.                                       |
| `git_action`                                                                                             | Stages, unstages, commits, aborts a merge, or creates, switches, and deletes branches.              |
| `git_sync`, `git_remote`                                                                                 | Fetch, pull, or push, and link or unlink the repository.                                            |
| `scholarly_lookup`                                                                                       | Finds sources in Crossref, arXiv, and Semantic Scholar, or by DOI, arXiv ID, or ISBN.               |

## Compile LaTeX from an agent

An agent doesn't need a project to exist first. It can turn a `.tex` file into
a PDF in three calls:

1. `create_project` with a name and the starting text files. The project is
   yours, or your organization's if you pass an `organizationId` from
   `list_organizations`. Add images with `create_file`, as base64 with
   `"encoding": "base64"`.
2. `compile`, which waits for the build and returns its job ID, its status, and
   the log.
3. `get_pdf` with that job ID.

Texfolia keeps the files of a project's latest successful build. A failed build
leaves them in place, and the next successful one replaces them.

Agent-created projects are ordinary projects: they count toward your plan's
storage limits, and their compiles toward your compile limits. Delete them as
you would any project.

## Disconnect a client

**Settings → Connections** lists the MCP apps you connected, what each can do,
and when you connected it. **Disconnect** ends an app's access right away. To use
it again, connect it again from the app.

## Limits

Each account can make 120 MCP requests a minute. Clients can also
create 5 projects and start 20 compiles a minute for you. A client you don't use
for 30 days has to sign in again.
