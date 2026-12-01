// The browser entry: loads the corpus, runs the suite, reports on window.
import { runSuite, wasmStartup } from "./suite.js";

declare global {
  interface Window {
    benchmark: Promise<unknown>;
  }
}

window.benchmark = (async () => {
  const startup = wasmStartup();
  const documents: Record<string, string> = await (await fetch("corpus.json")).json();
  const budget = Number(new URLSearchParams(location.search).get("budget") ?? 400);
  return { startup, results: runSuite(documents, budget) };
})();
