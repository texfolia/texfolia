const formats = {
  day: { month: "short", day: "numeric", year: "numeric" },
  time: { dateStyle: "short", timeStyle: "medium" },
} as const;

/** A date in the reader's own language and time zone, which the server lacks. */
export function LocalDate({
  value,
  show = "day",
}: {
  value: string;
  show?: keyof typeof formats;
}) {
  const format = new Intl.DateTimeFormat(undefined, formats[show]);
  return <time dateTime={value}>{format.format(new Date(value))}</time>;
}
