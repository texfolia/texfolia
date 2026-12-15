import catalog from "./symbols.json" with { type: "json" };

export type LatexSymbol = (typeof catalog)[number];
export const latexSymbols = catalog;

export function searchLatexSymbols(query: string) {
  const terms = query.trim().toLowerCase().replaceAll("\\", "").split(/\s+/);
  return latexSymbols.filter((symbol) => {
    const text =
      `${symbol.name} ${symbol.command} ${symbol.category} ${symbol.keywords.join(" ")}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
