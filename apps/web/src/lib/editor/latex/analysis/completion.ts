import type { Completion, CompletionSource } from "@codemirror/autocomplete";
import { latexCompletionSource } from "@texfolia/codemirror-lang-latex";

import { isIncludePath, type LatexAnalysis } from "./analysis";

function prefixed(
  values: readonly string[],
  prefix: string,
  type: string,
): Completion[] {
  let start = 0;
  let end = values.length;
  while (start < end) {
    const mid = (start + end) >>> 1;
    if ((values[mid] ?? "") < prefix) start = mid + 1;
    else end = mid;
  }
  const options: Completion[] = [];
  for (let i = start; i < values.length && options.length < 100; i++) {
    const label = values[i];
    if (!label?.startsWith(prefix)) break;
    options.push({ label, type });
  }
  return options;
}

export function latexCompletion(
  getAnalysis: () => LatexAnalysis,
  getPaths: () => readonly string[],
): CompletionSource {
  const includeCommands = new Set([
    "input",
    "include",
    "includegraphics",
    "bibliography",
    "addbibresource",
  ]);
  let lastPaths: readonly string[] | undefined;
  const fileOptions = new Map<string, string[]>();
  function pathsFor(command: string) {
    if (!includeCommands.has(command)) return [];
    const paths = getPaths();
    if (paths !== lastPaths) {
      fileOptions.clear();
      lastPaths = paths;
    }
    const cached = fileOptions.get(command);
    if (cached) return cached;
    const options = paths.filter((path) => isIncludePath(command, path)).sort();
    fileOptions.set(command, options);
    return options;
  }
  return (context) => {
    if (context.state.readOnly) return null;
    const line = context.state.doc.lineAt(context.pos);
    const before = context.state.sliceDoc(
      Math.max(line.from, context.pos - 250),
      context.pos,
    );
    if (
      /(?:^|[^\\])(?:\\\\)*%/.test(line.text.slice(0, context.pos - line.from))
    )
      return null;
    const argument =
      /(?:^|[^\\])(?:\\\\)*\\([a-z]+)\*?\s*(?:\[[^\]]*\]\s*){0,2}\{(?:[^{}]*,\s*)?([^{}\s,]*)$/i.exec(
        before,
      );
    const [, argumentCommand, prefix] = argument ?? [];
    if (argumentCommand && prefix !== undefined) {
      const command = argumentCommand;
      const analysis = getAnalysis();
      const options = /^(?:[a-z]*cite[a-z]*|nocite)$/i.test(command)
        ? prefixed(analysis.citations, prefix, "constant")
        : /^(?:ref|eqref|autoref|pageref|cref|crefrange|pagerefrange)$/i.test(
              command,
            )
          ? prefixed(analysis.labels, prefix, "reference")
          : prefixed(pathsFor(command), prefix, "file");
      return options.length
        ? { from: context.pos - prefix.length, options }
        : latexCompletionSource(context);
    }

    const command = /(?:^|[^\\])(?:\\\\)*(\\[a-zA-Z]*)$/.exec(before)?.[1];
    if (!command) return latexCompletionSource(context);
    const basic = latexCompletionSource(context);
    const standard = basic?.options ?? [];
    const standardLabels = new Set(standard.map(({ label }) => label));
    const commands = getAnalysis().commands;
    return {
      from: context.pos - command.length,
      options: [
        ...standard,
        ...prefixed(commands, command, "function").filter(
          ({ label }) => !standardLabels.has(label),
        ),
      ],
    };
  };
}
