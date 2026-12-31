type Cell = string | number | null;

function cell(value: Cell) {
  if (typeof value !== "string") return value === null ? "" : String(value);
  // A spreadsheet runs text that starts like a formula.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const toCsv = (rows: readonly (readonly Cell[])[]) =>
  rows.map((row) => row.map(cell).join(",")).join("\r\n");
