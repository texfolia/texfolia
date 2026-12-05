import { cn } from "cn";
import type { ReactNode } from "react";

// Shared parts for the landing page's product scenes. Scenes are pictures of
// an example project: one `role="img"` with a written description, drawn in
// the app's own tokens so they follow light and dark mode.

/** A stage that crops its panels and fades them into the page, like a window seen through a doorway. */
export function Stage({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "relative overflow-hidden [mask-image:linear-gradient(to_bottom,black_72%,transparent)] select-none [&_*]:pointer-events-none",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** An app window or floating panel. `raised` panels sit in front of another one. */
export function Panel({
  raised,
  className,
  children,
}: {
  raised?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "bg-background text-foreground flex flex-col overflow-hidden rounded-2xl ring-1",
        raised
          ? "ring-foreground/12 shadow-[0_24px_60px_-16px_rgb(0_0_0/0.22)] dark:shadow-[0_24px_60px_-16px_rgb(0_0_0/0.7)]"
          : "ring-foreground/8 shadow-sm",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PanelHeader({
  icon,
  title,
  aside,
}: {
  icon?: ReactNode;
  title: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b px-4 text-xs [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon && <span className="text-muted-foreground">{icon}</span>}
      <span className="font-medium">{title}</span>
      {aside && (
        <span className="text-muted-foreground ml-auto flex items-center gap-2">
          {aside}
        </span>
      )}
    </div>
  );
}

/** A LaTeX command, set heavier than the prose around it. */
export function Cmd({ children }: { children: ReactNode }) {
  return <span className="text-foreground font-medium">{children}</span>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>;
}

/** A coauthor's caret with their name beside it. */
export function Cursor({ name, solid }: { name: string; solid?: boolean }) {
  return (
    <span className="relative inline-flex items-center gap-1 align-middle">
      <span className="bg-foreground h-[1.2em] w-px" />
      <span
        className={cn(
          "rounded-md px-1 font-sans text-[10px] leading-4 font-medium",
          solid
            ? "bg-primary text-primary-foreground"
            : "bg-background ring-foreground/25 ring-1",
        )}
      >
        {name}
      </span>
    </span>
  );
}

export function Avatar({ initials }: { initials: string }) {
  return (
    <span className="bg-muted text-foreground grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-medium">
      {initials}
    </span>
  );
}

/** Numbered source lines. */
export function Code({
  lines,
  className,
}: {
  lines: { n: number; mark?: "agent" | "comment"; content: ReactNode }[];
  className?: string;
}) {
  return (
    <pre
      className={cn(
        "text-foreground/80 overflow-hidden py-3 font-mono text-[11px] leading-[1.6rem] sm:text-xs sm:leading-[1.7rem]",
        className,
      )}
    >
      {lines.map(({ n, mark, content }) => (
        <div
          key={n}
          className={cn(
            "flex border-l-2 border-transparent",
            mark === "agent" && "border-brand bg-brand/[0.06]",
            mark === "comment" && "bg-foreground/[0.04]",
          )}
        >
          <span className="text-muted-foreground/60 w-10 shrink-0 pr-3 text-right">
            {n}
          </span>
          <span className="whitespace-pre">{content}</span>
        </div>
      ))}
    </pre>
  );
}

/** A tab strip for open files. The first tab is the active one. */
export function Tabs({ names }: { names: string[] }) {
  return (
    <div className="bg-muted/40 flex h-9 shrink-0 items-stretch border-b text-xs">
      {names.map((name, index) => (
        <span
          key={name}
          className={cn(
            "flex items-center border-r px-3.5",
            index === 0
              ? "bg-background -mb-px font-medium"
              : "text-muted-foreground",
          )}
        >
          {name}
        </span>
      ))}
    </div>
  );
}

/** A static stand-in for a button inside a scene. */
export function FauxButton({
  primary,
  children,
}: {
  primary?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-xl px-3 text-xs font-medium [&_svg]:size-3.5",
        primary
          ? "bg-primary text-primary-foreground"
          : "ring-foreground/15 ring-1",
      )}
    >
      {children}
    </span>
  );
}
