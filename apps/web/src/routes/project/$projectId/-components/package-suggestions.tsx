import { Button } from "@texfolia/ui/components/button";

const packageReasons: Record<string, string> = {
  graphicx: "\\includegraphics",
  booktabs: "\\toprule/\\midrule/\\bottomrule",
  multirow: "\\multirow",
  float: "[H]",
};

/** Offers to load packages that inserted LaTeX needs. */
export function PackageSuggestions({
  packages,
  preambleFile,
  onAdd,
  onDismiss,
}: {
  packages: readonly string[];
  /** The file whose preamble loads them. */
  preambleFile: string;
  onAdd: (packageName: string) => void;
  onDismiss: (packageName: string) => void;
}) {
  return packages.map((packageName) => (
    <div
      key={packageName}
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
    >
      <span>
        Load <code>{packageName}</code> in {preambleFile} so{" "}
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
