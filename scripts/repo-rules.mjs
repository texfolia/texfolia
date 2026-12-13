/**
 * Mechanically enforced UI and workspace-package conventions.
 * Replaces unstructured prose rules from DESIGN.md and web-packages.md.
 */

const WEB_UI_RULES = [
  {
    id: "no-space-utilities",
    pattern: /(?<![\w-])space-[xy]-\d/,
    message: "use flex/grid with gap-* instead of space-x-* or space-y-*",
  },
  {
    id: "no-tailwind-palette-colors",
    pattern:
      /\b(?:text|bg|border|ring|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/,
    message:
      "use semantic theme tokens (e.g. text-muted-foreground, bg-muted) instead of Tailwind palette colors",
  },
  {
    id: "no-manual-dark-colors",
    pattern: /\bdark:(?:text|bg|border|ring|fill|stroke)-(?!\(--shiki-)/,
    message:
      "use semantic theme tokens instead of manual dark: color overrides (except --shiki-dark)",
  },
  {
    id: "no-raw-hex-classes",
    pattern: /\b(?:text|bg|border|ring|fill|stroke)-\[#[0-9a-fA-F]{3,8}\]/,
    allowLine: (line) =>
      line.includes("data-[pdf-dark=true]:[&_.react-pdf__Page]:bg-[#1a1a1a]!"),
    message:
      "use semantic theme tokens instead of raw hex values in Tailwind classes",
  },
  {
    id: "no-as-child",
    pattern: /\basChild\b/,
    message: "Base UI primitives use the render prop instead of asChild",
  },
  {
    id: "no-sonner",
    pattern: /from\s+["']sonner["']/,
    message: "use toast from #/components/ui/toast instead of sonner",
  },
  {
    id: "lucide-icons-only",
    pattern:
      /from\s+["'](?:@tabler\/icons[^"']*|lucide-react|@heroicons\/[^"']+)["']/,
    message: "use @lucide/solid instead of other icon libraries",
  },
  {
    id: "no-hardcoded-cmd-ctrl",
    pattern: /(?:Cmd\/Ctrl|⌘\/Ctrl)/,
    message:
      "adapt shortcut hints to the platform with bindingLabel and isMac instead of Cmd/Ctrl",
  },
];

const PEER_ONLY_PREFIXES = ["@codemirror/", "@tiptap/"];

/** Check a single `apps/web/src` TypeScript/TSX file for UI rule violations. */
export function checkWebUiSource(file, content) {
  if (file.startsWith("apps/web/src/components/ui/")) return [];
  const errors = [];
  const lines = content.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    for (const rule of WEB_UI_RULES) {
      if (rule.allowLine?.(line)) continue;
      if (rule.pattern.test(line)) {
        errors.push(`${file}:${index + 1}: [${rule.id}] ${rule.message}`);
      }
    }
  }
  return errors;
}

/** Check a workspace `packages/<name>/package.json` for peer-dependency rules. */
export function checkWorkspacePackageManifest(file, pkg) {
  const errors = [];
  const dependencies =
    pkg && typeof pkg.dependencies === "object" && pkg.dependencies !== null
      ? Object.keys(pkg.dependencies)
      : [];
  for (const dep of dependencies) {
    if (PEER_ONLY_PREFIXES.some((prefix) => dep.startsWith(prefix))) {
      errors.push(
        `${file}: [peer-only-editor-dep] move ${dep} from dependencies to peerDependencies so the app keeps a single instance`,
      );
    }
  }
  return errors;
}
