// Checks that the optimized JavaScript port matches the reference exactly.
import { readFileSync } from "node:fs";
import * as reference from "../../test/reference/index.js";
import { fuzzDocument, texFiles } from "../../test/differential.js";
import * as js from "./index.js";

const macros = { mymacro: { arguments: ["key", "prose"] }, emph: { arguments: ["path"], only: "check" } } as const;
function same(text: string) {
  for (const mode of ["count", "check"] as const)
    for (const options of [{ mode }, { mode, macros }]) {
      const want = reference.extractProse(text, options);
      if (JSON.stringify(js.extractProse(text, options)) !== JSON.stringify(want)) return `extractProse ${mode}`;
      for (const item of want)
        if (item.type === "prose") {
          const word = text.slice(item.from, item.to);
          if (js.decodeLatexWord(word) !== reference.decodeLatexWord(word)) return `decode ${JSON.stringify(word)}`;
        }
    }
  if (js.maskLatexSource(text) !== reference.maskLatexSource(text)) return "mask";
  if (JSON.stringify(js.wordEvents(text)) !== JSON.stringify(reference.wordEvents(text))) return "wordEvents";
}
const count = Number(process.argv[2] ?? 20000);
const root = new URL("../../../..", import.meta.url).pathname;
let bad = 0;
for (const file of texFiles(root)) {
  const why = same(readFileSync(file, "utf8"));
  if (why) { bad++; console.log(file, why); }
}
for (let seed = 1; seed <= count && bad < 5; seed++) {
  const text = fuzzDocument(seed);
  let why: string | undefined;
  try { reference.extractProse(text); } catch { continue; }
  why = same(text);
  if (why) { bad++; console.log(why, JSON.stringify(text)); }
}
console.log(bad ? `${bad} mismatches` : `identical on ${count} fuzzed documents`);
