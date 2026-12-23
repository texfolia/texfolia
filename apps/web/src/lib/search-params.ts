type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Reads search params as plain strings. The router reads them as JSON by
 * default, which rewrites the signed query of an OAuth request.
 */
export function parseSearch(search: string): SearchParams {
  const params = new URLSearchParams(search);
  return Object.fromEntries(
    [...new Set(params.keys())].map((name) => {
      const values = params.getAll(name);
      return [name, values.length > 1 ? values : values[0]];
    }),
  );
}

export function stringifySearch(search: SearchParams) {
  const params = new URLSearchParams(
    Object.entries(search).flatMap(([name, value = []]) =>
      [value].flat().map((one) => [name, one]),
    ),
  ).toString();
  return params && `?${params}`;
}
