import { afterEach, beforeEach, expect, jest, test } from "bun:test";

import * as Y from "yjs";

import { textChanges } from "../../collab-session.ts";
import type { AnalyzeRequest } from "./analysis.ts";
import { LatexAnalyzer } from "./analyzer.ts";

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

/** Holds the files that the messages describe, as the analysis worker does. */
class FakeWorker {
  files = new Map<string, string>();
  sentTexts = 0;
  onerror: (() => void) | undefined;
  terminate() {}
  postMessage({ paths, updates, deltas = [] }: AnalyzeRequest) {
    for (const path of this.files.keys())
      if (!paths.includes(path)) this.files.delete(path);
    for (const [path, text] of updates) this.files.set(path, text);
    this.sentTexts += updates.length;
    for (const [path, changes] of deltas) {
      let text = this.files.get(path)!;
      for (const { from, to, insert } of changes)
        text = text.slice(0, from) + insert + text.slice(to);
      this.files.set(path, text);
    }
  }
}

function openFile() {
  const workers: FakeWorker[] = [];
  const analyzer = new LatexAnalyzer(() => {
    workers.push(new FakeWorker());
    return workers.at(-1) as unknown as Worker;
  });
  analyzer.open(() => {});

  const doc = new Y.Doc();
  const text = doc.getText("content");
  text.insert(0, "One two three");
  const live = () => ({
    open: true,
    get text() {
      return text.toString();
    },
  });
  let path = "main.tex";
  analyzer.setProject([path], path);
  analyzer.update(path, live());
  text.observe((event) => analyzer.update(path, live(), textChanges(event)));
  return {
    analyzer,
    text,
    worker: () => workers.at(-1)!,
    edit: (change: () => void) => doc.transact(change),
    rename(to: string) {
      path = to;
      analyzer.setProject([to], to);
      analyzer.update(to, live());
    },
  };
}

test("the worker keeps up with a live document from its edits alone", () => {
  const { text, worker, edit } = openFile();
  jest.runAllTimers();
  edit(() => {
    text.insert(3, " and a half");
    text.delete(0, 3);
    text.insert(text.length, "!");
  });
  edit(() => text.delete(2, 4));
  edit(() => text.insert(0, "Zero "));
  jest.runAllTimers();
  expect(worker().files.get("main.tex")).toBe(text.toString());
  expect(worker().sentTexts).toBe(1);
});

test("a renamed file and a new worker both get the whole text", () => {
  const { text, worker, edit, rename } = openFile();
  jest.runAllTimers();
  edit(() => text.insert(0, "Zero "));
  rename("other.tex");
  edit(() => text.insert(0, "Less than "));
  jest.runAllTimers();
  expect([...worker().files]).toEqual([["other.tex", text.toString()]]);

  worker().onerror?.();
  edit(() => text.delete(0, 5));
  jest.runAllTimers();
  expect([...worker().files]).toEqual([["other.tex", text.toString()]]);
});

test("a closed file is sent again if its live document had moved on", () => {
  const { analyzer, text, worker } = openFile();
  jest.runAllTimers();
  analyzer.update("main.tex", { open: false, text: `${text} later` });
  jest.runAllTimers();
  expect(worker().files.get("main.tex")).toBe("One two three later");
  analyzer.update("main.tex", { open: true, text: "One two three later" });
  jest.runAllTimers();
  expect(worker().sentTexts).toBe(2);
});
