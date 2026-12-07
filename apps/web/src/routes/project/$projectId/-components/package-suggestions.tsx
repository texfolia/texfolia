import { Button } from "@texfolia/ui/components/button";
import { useSyncExternalStore } from "react";

import { packageInsertion } from "#/lib/editor/symbols/symbols";

import type { SymbolPreambleSource } from "./symbol-palette";

const packageReasons: Record<string, string> = {
  graphicx: "\\includegraphics",
  booktabs: "\\toprule/\\midrule/\\bottomrule",
  multirow: "\\multirow",
  float: "[H]",
};

type Props = {
  /** Packages that inserted LaTeX needs, loaded or not. */
  packages: readonly string[];
  /** The file whose preamble loads them. */
  preamble: SymbolPreambleSource;
  onAdd: (packageName: string) => void;
  onDismiss: (packageName: string) => void;
};

/**
 * Offers to load packages that inserted LaTeX needs. It follows the preamble
 * only while it has something to offer, so typing renders nothing otherwise.
 */
export function PackageSuggestions(props: Props) {
  return props.packages.length ? <NeededPackages {...props} /> : null;
}

function NeededPackages({ packages, preamble, onAdd, onDismiss }: Props) {
  // A string, so edits that load none of them render nothing.
  const needed = useSyncExternalStore(preamble.subscribe, () => {
    const source = preamble.getSource();
    return packages
      .filter((packageName) => packageInsertion(source, packageName) !== null)
      .join("\n");
  });
  if (!needed) return null;
  return needed.split("\n").map((packageName) => (
    <div
      key={packageName}
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
    >
      <span>
        Load <code>{packageName}</code> in {preamble.filename} so{" "}
        <code>{packageReasons[packageName] ?? packageName}</code> compiles.
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => onAdd(packageName)}
        >
          Add <code>{`\\usepackage{${packageName}}`}</code>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => onDismiss(packageName)}
        >
          Dismiss
        </Button>
      </div>
    </div>
  ));
}
