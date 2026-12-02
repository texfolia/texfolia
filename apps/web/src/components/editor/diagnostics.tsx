import {
  IconAlertCircle,
  IconAlertTriangle,
  IconBulb,
  IconInfoCircle,
} from "@tabler/icons-react";
import { cn } from "cn";
import type { ReactNode } from "react";

import { Button } from "#/components/ui/button";

export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";

/** A problem in a file. Lines and columns are 1-based. */
export type Diagnostic = {
  severity: DiagnosticSeverity;
  message: string;
  path?: string;
  line?: number;
  column?: number;
  /** The tool that reported it, such as a linter or compiler. */
  source?: string;
};

const icons = {
  error: IconAlertCircle,
  warning: IconAlertTriangle,
  info: IconInfoCircle,
  hint: IconBulb,
};

/** `main.tex:12:4`, or as much of it as the diagnostic knows. */
export function diagnosticLocation({ path, line, column }: Diagnostic) {
  if (!path) return line === undefined ? "" : `Line ${line}`;
  if (line === undefined) return path;
  return column === undefined ? `${path}:${line}` : `${path}:${line}:${column}`;
}

export type DiagnosticsProps<T extends Diagnostic> = {
  diagnostics: readonly T[];
  /** Opens the diagnostic's location. */
  onSelect?: (diagnostic: T) => void;
  /** Buttons after a diagnostic, such as quick fixes. */
  actions?: (diagnostic: T) => ReactNode;
  /** Replaces the location shown before the message. */
  location?: (diagnostic: T) => ReactNode;
  empty?: ReactNode;
  "aria-label"?: string;
  className?: string;
};

/** A list of errors and warnings, each opening its source. */
export function Diagnostics<T extends Diagnostic>({
  diagnostics,
  onSelect,
  actions,
  location = diagnosticLocation,
  empty = "No problems.",
  "aria-label": label = "Problems",
  className,
}: DiagnosticsProps<T>) {
  return (
    <section
      data-slot="diagnostics"
      aria-label={label}
      className={cn("h-full overflow-auto p-2 text-sm", className)}
    >
      {diagnostics.length ? (
        <ul className="flex flex-col gap-0.5">
          {diagnostics.map((diagnostic, index) => {
            const Icon = icons[diagnostic.severity];
            return (
              <li
                // Diagnostics have no identity of their own.
                // oxlint-disable-next-line react/no-array-index-key
                key={`${diagnosticLocation(diagnostic)}:${index}`}
                data-severity={diagnostic.severity}
                className="group/diagnostic flex items-start gap-1"
              >
                <Button
                  variant="ghost"
                  className="h-auto min-w-0 flex-1 justify-start gap-2 py-1.5 text-left font-normal whitespace-normal"
                  onClick={() => onSelect?.(diagnostic)}
                >
                  <Icon
                    aria-label={diagnostic.severity}
                    className="text-muted-foreground group-data-[severity=error]/diagnostic:text-destructive mt-0.5 shrink-0"
                  />
                  <span className="min-w-0">
                    <span>{diagnostic.message}</span>
                    <span className="text-muted-foreground block text-xs">
                      {location(diagnostic)}
                      {diagnostic.source && ` · ${diagnostic.source}`}
                    </span>
                  </span>
                </Button>
                {actions?.(diagnostic)}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground p-2">{empty}</p>
      )}
    </section>
  );
}
