import type { Diagnostic as CompileDiagnostic } from "@texfolia/contracts";
import type { Diagnostic } from "@texfolia/latex";

/**
 * A compiler diagnostic in the toolchain's shared format, so the editor shows
 * compile, syntax and lint problems the same way. The compiler only knows
 * lines, so it covers whole lines. Diagnostics without a project file and line
 * (such as a missing font) have no place in the source and give `undefined`.
 */
export function toToolchainDiagnostic({
  kind,
  severity,
  message,
  path,
  line,
  endLine,
}: CompileDiagnostic): (Diagnostic & { path: string }) | undefined {
  if (!path || !line) return undefined;
  return {
    source: "compile",
    code: kind,
    severity,
    message,
    path,
    line,
    ...(endLine !== undefined && endLine > line && { endLine }),
  };
}
