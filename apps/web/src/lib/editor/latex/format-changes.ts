import { diffArrays } from "diff";

import type { FormatChange } from "./format";

const maxTokenDiffChars = 8_000;

function splitLines(text: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 10) {
      lines.push(text.slice(start, i + 1));
      start = i + 1;
    } else if (code === 13) {
      if (text.charCodeAt(i + 1) === 10) i++;
      lines.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

function addMergedChange(
  changes: FormatChange[],
  from: number,
  to: number,
  insert: string,
) {
  if (from === to && !insert) return;
  const previous = changes.at(-1);
  if (previous?.to === from) {
    previous.to = to;
    previous.insert += insert;
  } else {
    changes.push({ from, to, insert });
  }
}

function trimCommonRange(
  before: string,
  after: string,
): { prefix: number; suffix: number } {
  const minLen = Math.min(before.length, after.length);
  let prefix = 0;
  while (
    prefix < minLen &&
    before.charCodeAt(prefix) === after.charCodeAt(prefix)
  )
    prefix++;
  const maxSuffix = minLen - prefix;
  let suffix = 0;
  while (
    suffix < maxSuffix &&
    before.charCodeAt(before.length - 1 - suffix) ===
      after.charCodeAt(after.length - 1 - suffix)
  )
    suffix++;
  return { prefix, suffix };
}

function appendTokenDiff(
  changes: FormatChange[],
  baseOffset: number,
  removedText: string,
  addedText: string,
) {
  const { prefix, suffix } = trimCommonRange(removedText, addedText);
  const oldMid = removedText.slice(prefix, removedText.length - suffix);
  const newMid = addedText.slice(prefix, addedText.length - suffix);
  const offset = baseOffset + prefix;
  if (!oldMid && !newMid) return;
  if (!oldMid || !newMid || oldMid.length + newMid.length > maxTokenDiffChars) {
    addMergedChange(changes, offset, offset + oldMid.length, newMid);
    return;
  }

  const before = oldMid.match(/\s+|\S/gu) ?? [];
  const after = newMid.match(/\s+|\S/gu) ?? [];
  // Treat whitespace runs as anchors even when indentation or line breaks change.
  const parts = diffArrays(before, after, {
    comparator: (left, right) =>
      left === right || (/^\s/.test(left) && /^\s/.test(right)),
    timeout: 250,
  });
  if (!parts) {
    addMergedChange(changes, offset, offset + oldMid.length, newMid);
    return;
  }

  let oldIndex = 0;
  let newIndex = 0;
  let position = offset;

  for (const part of parts) {
    if (part.added) {
      addMergedChange(changes, position, position, part.value.join(""));
      newIndex += part.value.length;
    } else if (part.removed) {
      const to =
        position +
        part.value.reduce((length, token) => length + token.length, 0);
      addMergedChange(changes, position, to, "");
      position = to;
      oldIndex += part.value.length;
    } else {
      for (let i = 0; i < part.value.length; i++) {
        const oldToken = before[oldIndex++] ?? "";
        const newToken = after[newIndex++] ?? "";
        if (oldToken !== newToken) {
          const { prefix: p, suffix: s } = trimCommonRange(oldToken, newToken);
          addMergedChange(
            changes,
            position + p,
            position + oldToken.length - s,
            newToken.slice(p, newToken.length - s),
          );
        }
        position += oldToken.length;
      }
    }
  }
}

/**
 * Computes minimal UTF-16 editor changes between `source` and `formatted` using
 * a line-first diff with bounded token-level refinement per changed hunk.
 */
export function formatChanges(
  source: string,
  formatted: string,
): FormatChange[] {
  if (source === formatted) return [];

  const { prefix, suffix } = trimCommonRange(source, formatted);
  const oldMid = source.slice(prefix, source.length - suffix);
  const newMid = formatted.slice(prefix, formatted.length - suffix);
  if (!oldMid || !newMid) {
    return [{ from: prefix, to: prefix + oldMid.length, insert: newMid }];
  }

  const beforeLines = splitLines(oldMid);
  const afterLines = splitLines(newMid);
  // Compare trimmed lines so reindenting thousands of lines has edit distance 0
  // instead of O(N * D) in Myers diff.
  const beforeTrimmed = beforeLines.map((line) => line.trim());
  const afterTrimmed = afterLines.map((line) => line.trim());
  const lineParts = diffArrays(beforeTrimmed, afterTrimmed, { timeout: 250 });
  if (!lineParts) {
    return [{ from: prefix, to: prefix + oldMid.length, insert: newMid }];
  }

  const changes: FormatChange[] = [];
  let oldLineIndex = 0;
  let newLineIndex = 0;
  let position = prefix;
  for (let i = 0; i < lineParts.length; i++) {
    const part = lineParts[i]!;
    if (!part.added && !part.removed) {
      for (let k = 0; k < part.value.length; k++) {
        const oldLine = beforeLines[oldLineIndex++]!;
        const newLine = afterLines[newLineIndex++]!;
        if (oldLine !== newLine) {
          const { prefix: p, suffix: s } = trimCommonRange(oldLine, newLine);
          addMergedChange(
            changes,
            position + p,
            position + oldLine.length - s,
            newLine.slice(p, newLine.length - s),
          );
        }
        position += oldLine.length;
      }
      continue;
    }
    // Pair adjacent removed + added hunks for fine-grained token diffing.
    let removedText = "";
    let addedText = "";
    while (
      i < lineParts.length &&
      (lineParts[i]!.removed || lineParts[i]!.added)
    ) {
      const current = lineParts[i]!;
      if (current.removed) {
        for (let k = 0; k < current.value.length; k++) {
          removedText += beforeLines[oldLineIndex++]!;
        }
      } else {
        for (let k = 0; k < current.value.length; k++) {
          addedText += afterLines[newLineIndex++]!;
        }
      }
      i++;
    }
    i--;
    if (removedText && addedText) {
      appendTokenDiff(changes, position, removedText, addedText);
    } else if (removedText) {
      addMergedChange(changes, position, position + removedText.length, "");
    } else if (addedText) {
      addMergedChange(changes, position, position, addedText);
    }
    position += removedText.length;
  }
  return changes;
}
