import { expect, test } from "bun:test";

import {
  createProseChecker,
  type ProseLint,
  type ProseRequest,
  type ProseResponse,
} from "./checker";

// Flags "teh" in each text, like the Harper worker would.
function fakeLints(text: string): ProseLint[] {
  return [...text.matchAll(/\bteh\b/g)].map(({ index }) => ({
    from: index,
    to: index + 3,
    kind: "Typo",
    message: "Did you mean the definite article?",
    suggestions: [{ kind: "replace", text: "the" }],
  }));
}

type TextLintRequest = Extract<ProseRequest, { texts: string[] }>;

// Answers like the Harper worker, one request at a time, when `flush` runs.
function fakeWorker(requests: TextLintRequest[], fail = false) {
  const worker = {
    onmessage: null as ((event: { data: ProseResponse }) => void) | null,
    onerror: null as (() => void) | null,
    terminated: false,
    terminate() {
      worker.terminated = true;
    },
    postMessage(data: ProseRequest) {
      if (!("texts" in data)) return;
      requests.push(data);
      queueMicrotask(() => {
        if (fail) return worker.onerror?.();
        worker.onmessage?.({
          data: { id: data.id, lints: data.texts.map(fakeLints) },
        });
      });
    },
  };
  return worker as unknown as Worker & { terminated: boolean };
}

test("lints texts and sends only texts it has not seen", async () => {
  const requests: TextLintRequest[] = [];
  const checker = createProseChecker(() => fakeWorker(requests));
  const [first, second] = await checker.lint("en-US", ["teh end", "fine"]);

  expect(first?.map(({ from, to }) => [from, to])).toEqual([[0, 3]]);
  expect(second).toEqual([]);
  expect(checker.cached("en-US", "teh end")).toEqual(first);

  await checker.lint("en-US", ["fine", "also teh"]);
  // Another language is checked separately.
  await checker.lint("en-GB", ["fine"]);

  expect(requests.map(({ language, texts }) => [language, texts])).toEqual([
    ["en-US", ["teh end", "fine"]],
    ["en-US", ["also teh"]],
    ["en-GB", ["fine"]],
  ]);
});

test("urgent texts go before queued ones", async () => {
  const requests: TextLintRequest[] = [];
  const checker = createProseChecker(() => fakeWorker(requests));
  const long = Array.from({ length: 3 }, (_, i) => `${"x".repeat(3_000)} ${i}`);
  const background = checker.lint("en-US", long);
  const urgent = checker.lint("en-US", ["on screen"], { urgent: true });
  await Promise.all([background, urgent]);

  // The first batch was already sent; the urgent text leads the next.
  expect(requests.map(({ texts }) => texts.length)).toEqual([2, 2]);
  expect(requests[1]?.texts[0]).toBe("on screen");
});

test("an aborted pass leaves the queue", async () => {
  const requests: TextLintRequest[] = [];
  const checker = createProseChecker(() => fakeWorker(requests));
  const pass = new AbortController();
  const texts = Array.from(
    { length: 3 },
    (_, i) => `${"y".repeat(3_000)} ${i}`,
  );
  void checker.lint("en-US", texts, { signal: pass.signal });
  pass.abort();
  await checker.lint("en-US", ["next pass"]);

  // The batch in flight finishes and is remembered; the rest is dropped.
  expect(requests.map(({ texts }) => texts)).toEqual([
    texts.slice(0, 2),
    ["next pass"],
  ]);
  expect(checker.cached("en-US", texts[0] as string)).toEqual([]);
});

test("a worker failure rejects pending lints and restarts on retry", async () => {
  let fail = true;
  const started: ReturnType<typeof fakeWorker>[] = [];
  const checker = createProseChecker(() => {
    const worker = fakeWorker([], fail);
    started.push(worker);
    return worker;
  });

  await expect(checker.lint("en-US", ["teh"])).rejects.toThrow(
    "The grammar checker failed to start.",
  );

  fail = false;

  expect(await checker.lint("en-US", ["teh"])).toHaveLength(1);
  expect(started.map(({ terminated }) => terminated)).toEqual([true, false]);
});

test("a full cache still returns every text's lints", async () => {
  const requests: TextLintRequest[] = [];
  const checker = createProseChecker(() => fakeWorker(requests), { runs: 1 });
  const lints = await checker.lint("en-US", ["teh a", "b", "c teh"]);

  expect(lints.map((list) => list.length)).toEqual([1, 0, 1]);
  expect(checker.cached("en-US", "teh a")).toBeUndefined();
});

test("Harper lints spelling and grammar with UTF-16 ranges", async () => {
  const [{ Dialect, LocalLinter }, { binaryInlined }, { lintText }] =
    await Promise.all([
      import("harper.js"),
      import("harper.js/binaryInlined"),
      import("./harper.worker"),
    ]);
  const linter = new LocalLinter({
    binary: binaryInlined,
    dialect: Dialect.Canadian,
  });
  await linter.setup();
  const text = "😀 This is an test. The colour is nice. Their is a probem.";
  const lints = await lintText(linter, text);
  const found = lints.map(({ from, to, kind }) => [text.slice(from, to), kind]);

  expect(found).toContainEqual(["an", "Miscellaneous"]);
  expect(found).toContainEqual(["probem", "Spelling"]);
  // Canadian English accepts "colour".
  expect(found.map(([word]) => word)).not.toContain("colour");

  const probem = lints.find(({ kind }) => kind === "Spelling");

  expect(probem?.suggestions).toContainEqual({
    kind: "replace",
    text: "problem",
  });

  await linter.dispose();
}, 30_000);

test("aborting checkDocument sends a cancel-document message to the worker", async () => {
  const sent: ProseRequest[] = [];
  const worker = {
    onmessage: null as ((event: { data: ProseResponse }) => void) | null,
    onerror: null as (() => void) | null,
    terminate() {},
    postMessage(data: ProseRequest) {
      sent.push(data);
      if ("type" in data && data.type === "cancel-document") {
        queueMicrotask(() => {
          worker.onmessage?.({ data: { id: data.id, cancelled: true } });
        });
      }
    },
  };
  const checker = createProseChecker(() => worker as unknown as Worker);
  const controller = new AbortController();
  void checker.checkDocument({
    docId: 42,
    language: "en-US",
    grammar: true,
    text: "\\begin{document}\nHello.\n\\end{document}",
    viewportFrom: 0,
    viewportTo: 40,
    urgentOnly: false,
    signal: controller.signal,
  });
  controller.abort();
  await Promise.resolve();

  expect(sent.map((m) => ("type" in m ? m.type : "texts"))).toEqual([
    "check-document",
    "cancel-document",
  ]);
  expect(sent[1]).toMatchObject({ type: "cancel-document", docId: 42 });
});
