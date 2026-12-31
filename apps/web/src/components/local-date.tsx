import { useHydrated } from "@tanstack/react-router";

const formats = {
  day: { month: "short", day: "numeric", year: "numeric" },
  minute: {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  },
  time: { dateStyle: "short", timeStyle: "medium" },
} as const;

/** A date in the reader's own language and time zone, once those are known. */
export function LocalDate({
  value,
  show = "day",
}: {
  value: string;
  show?: keyof typeof formats;
}) {
  const local = useHydrated();
  const format = new Intl.DateTimeFormat(local ? undefined : "en-US", {
    ...formats[show],
    timeZone: local ? undefined : "UTC",
  });
  return <time dateTime={value}>{format.format(new Date(value))}</time>;
}
