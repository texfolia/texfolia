import { IconRotate } from "@tabler/icons-react";
import { Button } from "@texfolia/ui/components/button";
import { cn } from "cn";
import type { ReactNode } from "react";

/**
 * One setting, as VS Code lists them: its category and title, what it does,
 * then its control. A modified setting has a mark at its edge and a reset
 * button.
 */
export function SettingRow({
  id,
  category,
  title,
  description,
  settingKey,
  modified,
  onReset,
  error,
  children,
}: {
  /** The control's id, which the title labels. */
  id?: string;
  category: string;
  title: string;
  description?: ReactNode;
  /** The key as the file writes it, such as `[compile] engine`. */
  settingKey?: string;
  modified?: boolean;
  onReset?: () => void;
  /** Why what's typed in the control can't be saved; the control points at it. */
  error?: { id: string; message: string };
  children?: ReactNode;
}) {
  const Label = id ? "label" : "span";
  return (
    <div
      data-modified={modified ? "" : undefined}
      className={cn(
        "group/setting relative flex min-w-0 flex-col gap-2 rounded-md py-3 pr-2 pl-4",
        "data-[modified]:before:bg-primary before:absolute before:inset-y-3 before:left-0 before:w-0.5 before:rounded-full",
        "focus-within:bg-muted/40 hover:bg-muted/40",
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <Label
            {...(id ? { htmlFor: id } : {})}
            className="block text-sm font-medium"
          >
            <span className="text-muted-foreground font-normal">
              {category}:{" "}
            </span>
            {title}
          </Label>
          {settingKey && (
            <code className="text-muted-foreground font-mono text-xs">
              {settingKey}
            </code>
          )}
        </div>
        {modified && onReset && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-my-1 shrink-0"
            aria-label={`Reset ${title}`}
            title="Reset to the default"
            onClick={onReset}
          >
            <IconRotate aria-hidden="true" />
          </Button>
        )}
      </div>
      {description && (
        <div className="text-muted-foreground max-w-prose text-sm">
          {description}
        </div>
      )}
      {children && <div className="max-w-md min-w-0">{children}</div>}
      <p
        id={error?.id}
        aria-live="polite"
        className="text-destructive max-w-prose text-sm empty:hidden"
      >
        {error?.message}
      </p>
    </div>
  );
}
