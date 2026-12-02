import { cn } from "cn";
import type { ReactNode } from "react";

import { Button } from "#/components/ui/button";

export type OutlineItem = {
  title: string;
  children?: readonly OutlineItem[];
};

export type OutlineProps<T extends OutlineItem> = {
  /** Headings, nested by level. */
  items: readonly T[];
  onSelect?: (item: T) => void;
  /** A tooltip for each heading, such as its file and line. */
  description?: (item: T) => string | undefined;
  /** The current heading, such as the one at the cursor. */
  isActive?: (item: T) => boolean;
  empty?: ReactNode;
  "aria-label"?: string;
  className?: string;
};

/** A document's headings as nested links, like a table of contents. */
export function Outline<T extends OutlineItem>({
  items,
  onSelect,
  description,
  isActive = () => false,
  empty = "Headings appear here.",
  "aria-label": label = "Outline",
  className,
}: OutlineProps<T>) {
  function branch(level: readonly T[]) {
    return (
      <ul className="flex flex-col gap-0.5">
        {level.map((item, index) => (
          // Headings can repeat, so their place tells them apart.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={`${item.title}:${index}`}>
            <Button
              variant="ghost"
              size="sm"
              className="aria-current:bg-accent h-auto min-h-8 w-full justify-start py-1.5 text-left font-normal whitespace-normal"
              title={description?.(item)}
              aria-current={isActive(item) ? "location" : undefined}
              onClick={() => onSelect?.(item)}
            >
              {item.title}
            </Button>
            {!!item.children?.length && (
              <div className="ml-3 border-l pl-1">
                {branch(item.children as readonly T[])}
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <nav
      data-slot="outline"
      aria-label={label}
      className={cn("p-2 text-sm", className)}
    >
      {items.length ? (
        branch(items)
      ) : (
        <p className="text-muted-foreground p-2 text-xs">{empty}</p>
      )}
    </nav>
  );
}
