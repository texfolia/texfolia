import type { Diagnostic } from "~/features/compile/diagnostics-schema";

/**
 * What the assistant reads of a build's diagnostics, in tokens. The whole
 * history has 24,000 (`context.ts`); this is about 55 diagnostics with their
 * hints, which holds every error of the documents Texfolia tests with. The
 * 527-page thesis with 32 errors needs 2,400.
 */
export const diagnosticsTokenBudget = 4_000;

const encoder = new TextEncoder();
const severityOrder = { error: 0, warning: 1, info: 2 } as const;

/** The estimate `context.ts` uses: about four UTF-8 bytes per token. */
function tokens(value: unknown) {
  return Math.ceil(encoder.encode(JSON.stringify(value)).byteLength / 4);
}

/**
 * Chooses the diagnostics to show: errors first, then warnings, then info, in
 * the log's order within each, as many as the budget holds. Later problems
 * often follow from the first, so what's left out is the end of the log's
 * warnings, never an error before a warning. It counts what it leaves out by
 * kind, with what the compiler left out already.
 */
export function chooseDiagnostics(
  diagnostics: readonly Diagnostic[],
  omittedByCompiler: Readonly<Record<string, number>> = {},
  budget = diagnosticsTokenBudget,
) {
  const ordered = diagnostics
    .map((diagnostic, index) => ({ diagnostic, index }))
    .sort(
      (a, b) =>
        severityOrder[a.diagnostic.severity] -
          severityOrder[b.diagnostic.severity] || a.index - b.index,
    );
  const shown: Diagnostic[] = [];
  const omitted: Record<string, number> = { ...omittedByCompiler };
  let used = 0;
  let full = false;
  for (const { diagnostic } of ordered) {
    const cost = tokens(diagnostic);
    // The first always fits, however long its message.
    if (!full && (shown.length === 0 || used + cost <= budget)) {
      shown.push(diagnostic);
      used += cost;
    } else {
      // Past the first that doesn't fit, nothing shows, so a warning never
      // takes the place of an error.
      full = true;
      omitted[diagnostic.kind] = (omitted[diagnostic.kind] ?? 0) + 1;
    }
  }
  return { diagnostics: shown, omitted };
}
