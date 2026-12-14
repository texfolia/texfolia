import { expect, test } from "bun:test";

import { emptyWordCount } from "@texfolia/latex-prose";

import {
  type AnalyzeRequest,
  type AnalyzeResponse,
  type AnalyzeWorkerResponse,
  emptyAnalysis,
} from "./analysis";
import { LatexAnalyzer } from "./analyzer";
import { createProjectAnalysisWorker } from "./worker";

function setup() {
  const workers: {
    requests: AnalyzeRequest[];
    terminated: boolean;
    onmessage: ((event: { data: AnalyzeResponse }) => void) | null;
    onerror: (() => void) | null;
  }[] = [];
  const analyzer = new LatexAnalyzer(() => {
    const worker = {
      requests: [] as AnalyzeRequest[],
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage: (data: AnalyzeRequest) => void worker.requests.push(data),
      terminate() {
        worker.terminated = true;
      },
    };
    workers.push(worker);
    return worker as unknown as Worker;
  });
  const results: number[] = [];
  analyzer.open(({ revision }) => results.push(revision));
  const answer = (revision: number) =>
    workers.at(-1)!.onmessage?.({
      data: {
        revision,
        analysis: emptyAnalysis,
        lint: [],
        words: emptyWordCount,
        outline: [],
      },
    });
  return { analyzer, workers, results, answer };
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("adding, renaming and removing files keeps the worker", () => {
  const { analyzer, workers } = setup();
  analyzer.update("main.tex", "main");
  analyzer.setProject(["main.tex"], "main.tex");
  analyzer.setProject(["main.tex", "a.tex"], "main.tex");
  analyzer.setProject(["main.tex", "b.tex"], "main.tex");
  analyzer.setProject(["main.tex"], "main.tex");

  expect(workers).toHaveLength(1);
  expect(workers[0]!.terminated).toBe(false);
  expect(workers[0]!.requests.map(({ updates }) => updates)).toEqual([
    [["main.tex", "main"]],
    [],
    [],
    [],
  ]);
  expect(workers[0]!.requests.map(({ paths }) => paths.length)).toEqual([
    1, 2, 2, 1,
  ]);
});

test("text reported before its path, or of a restored path, is sent with it", () => {
  const { analyzer, workers } = setup();
  analyzer.setProject(["main.tex"], "main.tex");
  analyzer.update("new.tex", "new");
  analyzer.setProject(["main.tex", "new.tex"], "main.tex");
  analyzer.setProject(["main.tex"], "main.tex");
  analyzer.setProject(["main.tex", "new.tex"], "main.tex");

  expect(workers[0]!.requests.map(({ updates }) => updates)).toEqual([
    [],
    [["new.tex", "new"]],
    [],
    [["new.tex", "new"]],
  ]);
});

test("batches edits and drops answers to earlier text", async () => {
  const { analyzer, workers, results, answer } = setup();
  analyzer.setProject(["main.tex"], "main.tex");
  analyzer.update("main.tex", "a");
  analyzer.update("main.tex", "ab");

  expect(workers[0]!.requests).toHaveLength(1);

  await wait(300);

  expect(workers[0]!.requests[1]).toMatchObject({
    revision: 2,
    updates: [["main.tex", "ab"]],
  });

  answer(1);
  answer(2);

  expect(results).toEqual([2]);
});

test("a failed worker is replaced with every file's text", () => {
  const { analyzer, workers } = setup();
  analyzer.update("main.tex", "main");
  analyzer.setProject(["main.tex"], "main.tex");
  workers[0]!.onerror?.();

  expect(workers[0]!.terminated).toBe(true);

  analyzer.setProject(["main.tex", "a.tex"], "main.tex");

  expect(workers).toHaveLength(2);
  expect(workers[1]!.requests[0]!.updates).toEqual([["main.tex", "main"]]);
});

test("closing stops the worker and reopening starts another", () => {
  const { analyzer, workers, results } = setup();
  analyzer.update("main.tex", "main");
  analyzer.setProject(["main.tex"], "main.tex");
  analyzer.close();

  expect(workers[0]!.terminated).toBe(true);

  workers[0]!.onmessage?.({
    data: {
      revision: 1,
      analysis: emptyAnalysis,
      lint: [],
      words: emptyWordCount,
      outline: [],
    },
  });

  expect(results).toEqual([]);

  analyzer.open(() => {});
  analyzer.setProject(["main.tex"], "main.tex");

  expect(workers[1]!.requests[0]!.updates).toEqual([["main.tex", "main"]]);
});

test("subsequent edits send incremental deltas and worker omits unchanged package commands", async () => {
  const responses: AnalyzeResponse[] = [];
  const wireResponses: AnalyzeWorkerResponse[] = [];
  const requests: AnalyzeRequest[] = [];
  const analyzer = new LatexAnalyzer(() => {
    const worker = {
      onmessage: null as
        | ((event: { data: AnalyzeWorkerResponse }) => void)
        | null,
      onerror: null as (() => void) | null,
      postMessage(data: AnalyzeRequest) {
        requests.push(data);
        inner.update(data);
      },
      terminate() {},
    };
    const inner = createProjectAnalysisWorker((res) => {
      wireResponses.push(res);
      worker.onmessage?.({ data: res });
    });
    inner.setPackageCommands({ amsmath: ["align", "gather"] });
    return worker as unknown as Worker;
  });

  analyzer.open((res) => responses.push(res));
  analyzer.update(
    "main.tex",
    "\\usepackage{amsmath}\n\\section{One}\nHello world.\n",
  );
  analyzer.setProject(["main.tex"], "main.tex");

  expect(requests[0]!.updates).toHaveLength(1);
  expect(requests[0]!.deltas).toBeUndefined();
  expect(wireResponses[0]!.analysis.commands).toEqual(["align", "gather"]);
  expect(responses[0]!.analysis.commands).toEqual(["align", "gather"]);

  analyzer.update(
    "main.tex",
    "\\usepackage{amsmath}\n\\section{One}\nHello there world.\n",
  );
  await wait(300);

  expect(requests[1]!.updates).toEqual([]);
  expect(requests[1]!.deltas).toEqual([
    ["main.tex", [{ from: 41, to: 41, insert: "there " }]],
  ]);
  expect(wireResponses[1]!.analysis.commands).toBeUndefined();
  expect(responses[1]!.analysis.commands).toEqual(["align", "gather"]);
});

test("live lint follows edits, rule changes and removed files without compiling", async () => {
  const { initLint } = await import("@texfolia/lint");
  await initLint();
  const results: AnalyzeWorkerResponse[] = [];
  const worker = createProjectAnalysisWorker((response) =>
    results.push(response),
  );
  const paths = ["main.tex", "chapter.tex"];
  const request = { revision: 1, paths, updates: [] };
  worker.update({
    ...request,
    updates: [
      ["main.tex", "Wait..."],
      ["chapter.tex", "Wait..."],
    ],
  });

  expect(results.at(-1)?.lint.map((item) => item.path)).toEqual(paths);

  worker.update({
    ...request,
    revision: 2,
    deltas: [["chapter.tex", [{ from: 4, to: 7, insert: "." }]]],
  });

  expect(results.at(-1)?.lint.map((item) => item.path)).toEqual(["main.tex"]);

  worker.update({ ...request, revision: 3, lintRules: { ellipsis: "off" } });

  expect(results.at(-1)?.lint).toEqual([]);

  worker.update({ ...request, revision: 4, lintRules: { ellipsis: "error" } });

  expect(results.at(-1)?.lint[0]?.severity).toBe("error");

  worker.update({ ...request, revision: 5, paths: ["chapter.tex"] });

  expect(results.at(-1)?.lint).toEqual([]);

  worker.dispose?.();
});
