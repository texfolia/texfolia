const PEER_ONLY_PREFIXES = ["@codemirror/", "@tiptap/"];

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
