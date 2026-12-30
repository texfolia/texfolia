import { Link } from "@tanstack/react-router";

import { LocalDate } from "#components/local-date.tsx";
import { SettingsSection } from "#components/settings/settings-ui.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table.tsx";
import {
  formatCompileDuration,
  formatUsdFromNanos,
} from "#lib/billing/pricing.ts";
import type { UsageEntry } from "#lib/server/usage.ts";

/** The latest agent replies or compiles. */
export function UsageRecent({
  meter,
  entries,
  showPeople,
}: {
  meter: "ai" | "compile";
  entries: readonly UsageEntry[];
  showPeople: boolean;
}) {
  const isAi = meter === "ai";
  return (
    <SettingsSection title={isAi ? "Recent replies" : "Recent compiles"} flush>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{isAi ? "Chat" : "Project"}</TableHead>
            <TableHead className="max-sm:hidden">When</TableHead>
            <TableHead className="text-right">
              {isAi ? "Cost" : "Time"}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) => {
            const project = entry.project.id ? (
              <Link
                to="/project/$projectId"
                params={{ projectId: entry.project.id }}
                className="underline-offset-4 hover:underline"
              >
                {entry.project.name}
              </Link>
            ) : (
              entry.project.name
            );
            const when = <LocalDate value={entry.createdAt} show="minute" />;
            const details = [
              isAi && project,
              entry.model,
              showPeople && entry.person,
            ].filter(Boolean);
            return (
              <TableRow key={entry.id}>
                <TableCell className="w-full max-w-0 leading-normal">
                  <div className="truncate">
                    {isAi ? entry.chat : project}
                    {entry.failed && (
                      <span className="text-destructive ms-2 text-xs">
                        Failed
                      </span>
                    )}
                  </div>
                  <div className="text-muted-foreground truncate text-xs">
                    <span className="sm:hidden">
                      {when}
                      {details.length > 0 && " · "}
                    </span>
                    {details.map((detail, index) => (
                      <span key={index}>
                        {index > 0 && " · "}
                        {detail}
                      </span>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground tabular-nums max-sm:hidden">
                  {when}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {isAi
                    ? formatUsdFromNanos(entry.costNanos)
                    : formatCompileDuration(entry.units)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </SettingsSection>
  );
}
