export { decodeLatexWord } from "./accents.js";
export {
  countWords,
  emptyWordCount,
  wordEvents,
  type WordCount,
  type WordCountFile,
  type WordCounts,
  type WordCountSection,
  type WordEvent,
} from "./count.js";
export {
  extractProse,
  extractWords,
  ProseDocument,
  type ProseItem,
  type ProseMarker,
  type ProseMode,
  type ProseOptions,
  type ProseRole,
  type ProseSpan,
  type ProseWords,
} from "./extract.js";
export {
  macroSignatures,
  type ArgumentKind,
  type MacroSignature,
} from "./macros.js";
export { maskLatexSource } from "./mask.js";
export { resolveTexInclude, scanBalanced, skipSpace } from "./scan.js";
export { proseRuns, proseRunSource, type ProseRun } from "./runs.js";
