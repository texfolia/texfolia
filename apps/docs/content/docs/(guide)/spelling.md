---
title: Spelling
description: Spell checking, languages, and your personal dictionary.
---

Texfolia checks spelling in `.tex` and `.ltx` files as you type. Misspelled
words get a wavy underline. Hover one to see up to five suggestions, or choose
**Add to dictionary**.

## What's checked

Only your document's text is checked. Texfolia skips:

- Commands, environment names, and math
- Comments and verbatim text, such as `\verb` and `lstlisting`
- Labels, references, and citation keys
- Arguments that hold file names, units, or glossary keys
- The preamble, except `\title`

Hyphenated words are checked one part at a time. Accents written as commands,
such as `caf\'e`, are read as the letters they produce. Acronyms, numbers, and
single letters are skipped. Package and class files aren't checked.

## Language

Each project has one spelling language, set in **Settings → Project →
Spelling**: English (US), English (UK), French, German, or Spanish. Choose
**Off** to turn checking off. New projects use English (US).

German compound words that the dictionary doesn't list may be flagged.

## Personal dictionary

Your personal dictionary applies to every project and language. Edit it in
**Settings → Spelling**, or add words with **Add to dictionary** in the editor,
which saves right away. A word added in lowercase also accepts its capitalized
form.

Your dictionary is saved in this browser, and isn't shared with other devices.
