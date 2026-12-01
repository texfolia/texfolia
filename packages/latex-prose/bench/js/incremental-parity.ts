// Checks JsProseDocument against fresh parses over random edit sequences.
import { fuzzDocument } from "../../test/differential.js";
import * as reference from "../../test/reference/index.js";
import { JsProseDocument } from "./incremental.js";
import { decodeLatexWord, extractProse } from "./index.js";

function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
}
const count = Number(process.argv[2] ?? 5000);
let bad = 0;
for (let seed = 1; seed <= count && bad < 3; seed++) {
  const rand = random(seed * 7919);
  const mode = rand() < 0.5 ? "count" : "check";
  const parts = 1 + Math.floor(rand() * 12);
  let text = Array.from({ length: parts }, (_, i) => fuzzDocument(seed * 17 + i)).join("\n");
  try { reference.extractProse(text); } catch { continue; }
  const doc = new JsProseDocument(text, { mode });
  for (let step = 0; step < 8; step++) {
    const from = Math.floor(rand() * (text.length + 1));
    const to = Math.min(text.length, from + Math.floor(rand() * 20));
    const insert = fuzzDocument(seed * 31 + step).slice(0, Math.floor(rand() * 40));
    text = text.slice(0, from) + insert + text.slice(to);
    doc.setText(text);
    const want = extractProse(text, { mode });
    const got = doc.items();
    let why = "";
    if (JSON.stringify(got) !== JSON.stringify(want)) why = "items";
    else if (mode === "count" && JSON.stringify(doc.wordEvents()) !== JSON.stringify(reference.wordEvents(text))) why = "wordEvents";
    else {
      const words = doc.words();
      const spans = want.filter((i) => i.type === "prose");
      if (JSON.stringify(words.words) !== JSON.stringify(spans.map((i) => decodeLatexWord(text.slice(i.from, i.to))))) why = "words";
    }
    if (why) {
      bad++;
      console.log(`seed ${seed} step ${step} ${mode}: ${why}`);
      break;
    }
  }
}
console.log(bad ? `${bad} mismatches` : `identical on ${count} edit sequences`);
