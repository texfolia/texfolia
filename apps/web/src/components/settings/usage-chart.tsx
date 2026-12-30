import { useState } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#components/ui/tooltip.tsx";
import { formatDayOf } from "#lib/usage-month.ts";

/** One bar for each day of a month. */
export function UsageChart({
  label,
  month,
  days,
  steps,
  format,
}: {
  label: string;
  month: string;
  days: readonly number[];
  /** Round amounts that the scale can end at, from small to large. */
  steps: readonly number[];
  format: (amount: number) => string;
}) {
  const largest = Math.max(...days);
  const top = steps.find((step) => step >= largest) ?? largest;
  const columns = days.map((amount, index) => ({
    amount,
    number: index + 1,
    day: formatDayOf(month, index + 1),
  }));

  return (
    <div className="flex gap-3 text-xs tabular-nums">
      <div
        aria-hidden="true"
        className="text-muted-foreground -my-2 flex h-40 flex-col justify-between text-right leading-4 whitespace-nowrap"
      >
        <span>{format(top)}</span>
        <span>{format(top / 2)}</span>
        <span>0</span>
      </div>
      <div className="min-w-0 flex-1">
        <ol
          aria-label={label}
          className="before:border-border after:border-border relative flex h-36 border-b before:absolute before:inset-x-0 before:top-0 before:border-t after:absolute after:inset-x-0 after:top-1/2 after:border-t"
        >
          {columns.map(({ amount, day }) => (
            <li key={day} className="relative z-1 h-full flex-1">
              {amount > 0 && (
                <DayBar
                  day={day}
                  amount={format(amount)}
                  height={`${(amount / top) * 100}%`}
                />
              )}
            </li>
          ))}
        </ol>
        <div
          aria-hidden="true"
          className="text-muted-foreground mt-1.5 flex h-4"
        >
          {columns.map(({ day, number }) => (
            <span key={day} className="flex w-0 flex-1 justify-center">
              {number % 7 === 1 && number}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The whole column can be pointed at, and the hint sits on its bar. */
function DayBar({
  day,
  amount,
  height,
}: {
  day: string;
  amount: string;
  height: string;
}) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="group flex h-full items-end justify-center px-px" />
        }
      >
        <span className="sr-only">
          {day}: {amount}
        </span>
        <span
          ref={setBar}
          aria-hidden="true"
          className="bg-foreground/75 group-hover:bg-foreground block min-h-0.5 w-full max-w-6 rounded-t-sm"
          style={{ height }}
        />
      </TooltipTrigger>
      <TooltipContent anchor={bar} aria-hidden="true">
        <span className="font-medium tabular-nums">{amount}</span>
        <span className="text-muted-foreground">{day}</span>
      </TooltipContent>
    </Tooltip>
  );
}
