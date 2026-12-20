import { error } from "@sveltejs/kit";

import type { PageLoad } from "./$types";

const PAGES: Record<
  string,
  { title: string; subtitle: string; points: string[] }
> = {
  editor: {
    title: "LaTeX Editor",
    subtitle:
      "Fast CodeMirror 6 editing with LaTeX syntax, formatting, Vim mode, and live linting.",
    points: [
      "Instant file switching across multi-file projects",
      "Built-in @texfolia/fmt formatter and @texfolia/lint diagnostics",
      "Zero-lag editing on thesis-scale documents",
    ],
  },
  collaboration: {
    title: "Real-Time Collaboration",
    subtitle:
      "Co-author manuscripts with CRDT sync, shareable links, and inline review threads.",
    points: [
      "Yjs CRDT synchronization across simultaneous sessions",
      "Role-based access: Owner, Editor, Reviewer, Viewer",
      "Inline line-anchored comments and resolution workflow",
    ],
  },
  "compile-api": {
    title: "Compile API",
    subtitle:
      "Programmatic LaTeX-to-PDF compilation via REST with Bearer API keys.",
    points: [
      "POST /api/v1/compile with pdfLaTeX, XeLaTeX, or LuaLaTeX",
      "Manage scoped tf_ API keys from Settings",
      "Structured diagnostics and build logs in JSON or raw PDF",
    ],
  },
  git: {
    title: "Git Sync",
    subtitle: "Connect your LaTeX projects to GitHub or GitLab repositories.",
    points: [
      "Branch-aware repository linking per project",
      "Works seamlessly alongside browser collaboration",
      "Keep full version history in your existing Git host",
    ],
  },
  lsp: {
    title: "LaTeX Language Server",
    subtitle:
      "Consistent syntax, linting, and formatting across browser, VS Code, and Zed.",
    points: [
      "Powered by shared @texfolia/latex, @texfolia/lint, and @texfolia/fmt packages",
      "Fast diagnostics as you type",
      "Zero local TeX Live install required",
    ],
  },
  "mcp-server": {
    title: "MCP Server",
    subtitle:
      "Connect AI agents and editors directly to your Texfolia workspace via Model Context Protocol.",
    points: [
      "Standards-compliant JSON-RPC endpoint at /mcp",
      "OAuth 2.1 consent flow for external clients",
      "Inspect and compile projects safely with user permissions",
    ],
  },
  agent: {
    title: "Texfolia AI Assistant",
    subtitle:
      "Context-aware LaTeX drafting, error diagnosis, and citation help.",
    points: [
      "Persistent conversation threads per project",
      "Reads your active .tex file for accurate fixes",
      "Runs through Cloudflare AI Gateway",
    ],
  },
  students: {
    title: "Texfolia for Students",
    subtitle:
      "Write homework, lab reports, and capstone papers without fighting local TeX installs.",
    points: [
      "Free tier with unlimited projects",
      "Ready-to-use article, paper, and Beamer templates",
      "Share view or review links with TAs and advisors",
    ],
  },
  research: {
    title: "Texfolia for Researchers",
    subtitle:
      "Collaborate on preprints, journal submissions, and conference papers.",
    points: [
      "Multi-file manuscript tree with BibTeX and Crossref lookup",
      "pdfLaTeX, XeLaTeX, and LuaLaTeX support",
      "Build history and reproducible PDF artifacts",
    ],
  },
  teams: {
    title: "Texfolia for Teams & Labs",
    subtitle: "Shared workspaces, organizations, and centralized seat billing.",
    points: [
      "Organization-owned projects with team permissions",
      "Invite lab members by email",
      "Usage exports and consolidated Stripe billing",
    ],
  },
  theses: {
    title: "Theses & Dissertations",
    subtitle:
      "Built to stay responsive on hundreds of pages and dozens of chapters.",
    points: [
      "Sub-200ms open-to-editable on large documents",
      "Modular \\input chapter organization",
      "Clean rebuilds and full build log inspection",
    ],
  },
  presentations: {
    title: "Beamer Presentations",
    subtitle:
      "Author crisp mathematical slide decks with instant PDF previews.",
    points: [
      "Built-in Beamer starter template",
      "Fast incremental recompilation",
      "One-click PDF download for talks",
    ],
  },
  reports: {
    title: "Technical Reports",
    subtitle: "Automate and collaborate on engineering and scientific reports.",
    points: [
      "Consistent formatting with @texfolia/fmt",
      "Compile API for CI/CD report generation",
      "Inline review comments before publication",
    ],
  },
};

export const load: PageLoad = ({ params }) => {
  const page = PAGES[params.slug];
  if (!page) throw error(404, "Page not found");
  return page;
};
