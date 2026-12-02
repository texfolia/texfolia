import { cn } from "cn";
import { useId, useRef, useState } from "react";

export type TableSize = { rows: number; columns: number };

export type TablePickerProps = {
  value: TableSize;
  onValueChange: (size: TableSize) => void;
  /** Called on click or Enter, such as to insert the table right away. */
  onPick?: (size: TableSize) => void;
  maxRows?: number;
  maxColumns?: number;
  "aria-label"?: string;
  className?: string;
};

const steps: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * Picks a table size by sweeping over a grid with a pointer or the arrow keys.
 * One cell is in the tab order; Home and End jump to the row's ends.
 */
export function TablePicker({
  value,
  onValueChange,
  onPick,
  maxRows = 8,
  maxColumns = 10,
  "aria-label": label = "Table size",
  className,
}: TablePickerProps) {
  const [hover, setHover] = useState<TableSize | null>(null);
  const hintId = useId();
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const shown = hover ?? value;
  const move = (rows: number, columns: number) => {
    const next = {
      rows: Math.min(maxRows, Math.max(1, rows)),
      columns: Math.min(maxColumns, Math.max(1, columns)),
    };
    onValueChange(next);
    cells.current.get(`${next.rows}x${next.columns}`)?.focus();
  };
  return (
    <div
      data-slot="table-picker"
      className={cn("flex flex-col gap-1", className)}
    >
      <div
        role="group"
        aria-label={label}
        aria-describedby={hintId}
        className="grid w-fit gap-0.5"
        style={{ gridTemplateColumns: `repeat(${maxColumns}, 1rem)` }}
        onPointerLeave={() => setHover(null)}
      >
        {Array.from({ length: maxRows }, (_, row) =>
          Array.from({ length: maxColumns }, (_, column) => {
            const rows = row + 1;
            const columns = column + 1;
            const selected = rows === value.rows && columns === value.columns;
            return (
              <button
                key={`${rows}x${columns}`}
                ref={(element) => {
                  if (element) cells.current.set(`${rows}x${columns}`, element);
                  else cells.current.delete(`${rows}x${columns}`);
                }}
                type="button"
                tabIndex={selected ? 0 : -1}
                aria-label={`${rows} by ${columns}`}
                aria-pressed={selected}
                data-highlighted={
                  rows <= shown.rows && columns <= shown.columns
                    ? ""
                    : undefined
                }
                className="border-border bg-background focus-visible:ring-ring data-highlighted:border-primary data-highlighted:bg-primary/25 size-4 rounded-[3px] border outline-none focus-visible:ring-2"
                onPointerEnter={() => setHover({ rows, columns })}
                onClick={() => {
                  onValueChange({ rows, columns });
                  onPick?.({ rows, columns });
                }}
                onKeyDown={(event) => {
                  const delta = steps[event.key];
                  if (event.key === "Home") move(rows, 1);
                  else if (event.key === "End") move(rows, maxColumns);
                  else if (delta) move(rows + delta[0], columns + delta[1]);
                  else return;
                  event.preventDefault();
                }}
              />
            );
          }),
        )}
      </div>
      <p
        id={hintId}
        aria-live="polite"
        className="text-muted-foreground text-xs tabular-nums"
      >
        {shown.rows} × {shown.columns}
        <span className="sr-only">
          {" "}
          rows by columns. Use the arrow keys to resize.
        </span>
      </p>
    </div>
  );
}
