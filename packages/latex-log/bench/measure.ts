// Timing helpers shared by the Bun, browser and workerd runs. No Bun or Node
// APIs, so the browser bundle can use them too.

export type Timing = {
  /** Milliseconds per parse. */
  median: number;
  p95: number;
  min: number;
  runs: number;
};

export function summarize(samples: number[]): Timing {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  return {
    median: at(0.5),
    p95: at(0.95),
    min: sorted[0]!,
    runs: sorted.length,
  };
}

/**
 * Runs `fn` a few times to warm up, then until `budgetMs` has passed (at
 * least `minRuns`, at most `maxRuns` times), and summarizes the times.
 */
export function measure(
  fn: () => unknown,
  { budgetMs = 1500, minRuns = 15, maxRuns = 400, warmup = 5 } = {},
): Timing {
  for (let i = 0; i < warmup; i++) fn();
  const samples: number[] = [];
  const started = performance.now();
  while (
    samples.length < minRuns ||
    (samples.length < maxRuns && performance.now() - started < budgetMs)
  ) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  return summarize(samples);
}
