import { cn } from "cn";
import { useState } from "react";

import { OptionSelect } from "#components/option-select.tsx";
import { PlanButton } from "#components/pricing/plan-button.tsx";
import { PlanMark } from "#components/pricing/plan-mark.tsx";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table.tsx";
import {
  aiMarkupPercent,
  type BillingInterval,
  compileNanosPerHour,
  formatCompileDuration,
  formatPrice,
  formatStorageBytes,
  formatUsdFromNanos,
  nanosPerUsd,
  type PlanId,
  plans,
  storageNanosPerGbMonth,
} from "#lib/billing/pricing.ts";

const planIds = ["free", "pro", "team"] as const;

type Value = string | boolean;
type Row = { label: string } & Record<PlanId, Value>;

const everyPlan = (label: string, value: Value = true): Row => ({
  label,
  free: value,
  pro: value,
  team: value,
});
const usd = (nanos: bigint) => formatUsdFromNanos(Number(nanos));
const teamOnly = (label: string): Row => ({
  label,
  free: false,
  pro: false,
  team: true,
});

/** `format` returns nothing for a plan that includes none. */
function usageRow(
  label: string,
  format: (included: (typeof plans)[PlanId]["included"]) => string,
): Row {
  function value(id: PlanId) {
    const amount = format(plans[id].included);
    return Boolean(amount) && amount + (plans[id].perMember ? "/user" : "");
  }
  return { label, free: value("free"), pro: value("pro"), team: value("team") };
}

const groups: { name?: string; rows: Row[] }[] = [
  {
    rows: [
      usageRow("Storage", ({ storageBytes }) =>
        formatStorageBytes(storageBytes),
      ),
      usageRow("Compile time a month", ({ compileSeconds }) =>
        formatCompileDuration(compileSeconds),
      ),
      usageRow("AI credit a month", ({ aiNanos }) =>
        aiNanos ? formatPrice(aiNanos / nanosPerUsd) : "",
      ),
    ],
  },
  {
    name: "Extra usage",
    rows: [
      everyPlan("Storage", `${usd(storageNanosPerGbMonth)}/GB/month`),
      everyPlan("Compile time", `${usd(compileNanosPerHour)}/hour`),
      everyPlan("AI", `Cost plus ${aiMarkupPercent}%`),
    ],
  },
  {
    name: "Core",
    rows: [
      everyPlan("Live collaboration"),
      everyPlan("Review comments"),
      everyPlan("Share links"),
      everyPlan("pdfLaTeX, XeLaTeX, and LuaLaTeX"),
      everyPlan("GitHub and GitLab"),
      everyPlan("MCP server"),
      { label: "AI agent", free: "Prepaid credit", pro: true, team: true },
    ],
  },
  {
    name: "Team",
    rows: [
      teamOnly("Pooled usage"),
      teamOnly("Shared projects on one bill"),
      teamOnly("Roles and teams"),
    ],
  },
];

const planOptions = planIds.map((id) => ({ value: id, label: plans[id].name }));

/**
 * A phone has room for one plan, so a row is its label and one value. On a
 * wider screen, the second column starts where the second card does.
 */
const row =
  "flex items-center justify-between gap-4 border-0 hover:bg-transparent md:grid md:grid-cols-[calc((100%+1rem)/3)_repeat(3,minmax(0,1fr))] md:items-stretch md:gap-0 dark:hover:bg-transparent";
const label =
  "text-muted-foreground flex min-h-11 items-center p-0 text-left leading-5 font-normal whitespace-normal";
const cell =
  "flex min-h-11 items-center gap-2 p-0 leading-5 whitespace-normal tabular-nums md:border-l md:pl-4 lg:pl-8";
const title = "text-2xl leading-8 font-medium tracking-[-0.02em]";

function TableValue({ value }: { value: Value }) {
  return (
    <>
      <PlanMark included={value !== false} />
      {typeof value === "string" ? (
        value
      ) : (
        <span className="sr-only">{value ? "Yes" : "No"}</span>
      )}
    </>
  );
}

export function PlanTable({ interval }: { interval: BillingInterval }) {
  const [shown, show] = useState<PlanId>("pro");
  const columnClass = (id: PlanId) => id !== shown && "max-md:hidden";
  return (
    <section
      aria-label="Compare plans"
      className="pt-24 text-[0.9375rem] md:max-lg:text-sm lg:pt-36"
    >
      <div className="bg-background sticky top-14 z-10 border-b py-3 md:hidden">
        <OptionSelect
          aria-label="Plan"
          options={planOptions}
          value={shown}
          onValueChange={show}
          className="border-0 bg-transparent px-0 text-2xl font-medium tracking-[-0.02em] shadow-none before:hidden sm:text-2xl dark:bg-transparent"
        />
      </div>
      {/* `Table` scrolls sideways, which would keep its header from sticking.
          The roles stay when the rows are laid out as a grid. */}
      <table role="table" className="block w-full">
        <TableHeader
          role="rowgroup"
          className="bg-background sticky top-14 z-10 block max-md:sr-only"
        >
          <TableRow role="row" className={row}>
            <TableHead
              role="columnheader"
              className={cn(title, "text-foreground h-auto p-0 py-3")}
            >
              Features
            </TableHead>
            {planIds.map((id) => (
              <TableHead
                key={id}
                role="columnheader"
                className={cn(
                  title,
                  "text-foreground h-auto p-0 py-3 md:pl-4 lg:pl-8",
                  columnClass(id),
                )}
              >
                {plans[id].name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {groups.map(({ name, rows }) => (
          <TableBody
            key={name ?? "Usage"}
            role="rowgroup"
            className={cn("block", !name && "pt-6 md:pt-14")}
          >
            {name && (
              <TableRow
                role="row"
                className="block border-0 hover:bg-transparent dark:hover:bg-transparent"
              >
                <TableHead
                  role="columnheader"
                  scope="colgroup"
                  colSpan={4}
                  className={cn(
                    title,
                    "text-foreground block h-auto p-0 pt-10 pb-6 md:pb-10",
                  )}
                >
                  {name}
                </TableHead>
              </TableRow>
            )}
            {rows.map((one) => (
              <TableRow key={one.label} role="row" className={row}>
                <TableHead role="rowheader" scope="row" className={label}>
                  {one.label}
                </TableHead>
                {planIds.map((id) => (
                  <TableCell
                    key={id}
                    role="cell"
                    className={cn(cell, columnClass(id))}
                  >
                    <TableValue value={one[id]} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        ))}
      </table>
      <div className={cn(row, "mt-10")}>
        {planIds.map((id) => (
          <div
            key={id}
            className={cn(
              "w-full md:pl-4 md:first:col-start-2 lg:pl-8",
              columnClass(id),
            )}
          >
            <PlanButton
              plan={id}
              interval={interval}
              size="xl"
              className="w-full md:max-lg:px-0 md:max-lg:text-sm"
            />
          </div>
        ))}
      </div>
    </section>
  );
}
