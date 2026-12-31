import { Link } from "@tanstack/react-router";

import type { UsageShare } from "#lib/server/usage.ts";

const shown = 6;

/** What used the most, each with a bar relative to the first. */
export function UsageShares({
  title,
  shares,
  format,
  linked,
}: {
  title: string;
  shares: readonly UsageShare[];
  format: (amount: number) => string;
  /** Whether each one is a project to open. */
  linked?: boolean;
}) {
  const rest = shares.slice(shown);
  const rows = shares.slice(0, shown);
  if (rest.length)
    rows.push({
      id: null,
      name: `${rest.length} more`,
      amount: rest.reduce((sum, { amount }) => sum + amount, 0),
    });
  const largest = Math.max(...rows.map(({ amount }) => amount), 1);

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="flex flex-col gap-3">
        {rows.map(({ id, name, amount }) => (
          <li key={id ?? name} className="flex flex-col gap-1.5 text-sm">
            <div className="flex justify-between gap-4">
              {linked && id ? (
                <Link
                  to="/project/$projectId"
                  params={{ projectId: id }}
                  className="truncate underline-offset-4 hover:underline"
                >
                  {name}
                </Link>
              ) : (
                <span className="truncate">{name}</span>
              )}
              <span className="text-muted-foreground shrink-0 tabular-nums">
                {format(amount)}
              </span>
            </div>
            <span
              aria-hidden="true"
              className="bg-foreground/25 block h-1 min-w-0.5 rounded-full"
              style={{ width: `${(amount / largest) * 100}%` }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
