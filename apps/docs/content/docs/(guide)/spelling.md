---
title: Spelling and grammar
description: Spelling and grammar checking, languages, and your personal dictionary.
---

Texfolia checks spelling and grammar in `.tex` and `.ltx` files as you type,
with [Harper](https://writewithharper.com). Spelling mistakes get a red wavy
underline, and grammar problems a blue one. Hover one to see what's wrong and
up to five suggestions. For a misspelled word, you can also choose **Add to
dictionary**.

## What's checked

Only your document's text is checked. Texfolia skips:

- Commands, environment names, and math
- Comments and verbatim text, such as `\verb` and `lstlisting`
- Labels, references, and citation keys
- Arguments that hold file names, units, or glossary keys
- The preamble, except `\title`

Grammar is checked a paragraph at a time, so a sentence that runs through
`\emph{…}`, a citation, or inline math is still read as one sentence. Accents
written as commands, such as `caf\'e`, are read as the letters they produce.
Acronyms, numbers, and single letters aren't flagged as misspelled. Package
and class files aren't checked.

Suggestions you can click appear only where the text reads the same in your
source. Elsewhere, such as across a command, fix it by hand.

## Language

Each project has one language, set in **Settings → Project → Spelling and
grammar**: English (US), English (UK), or English (Canada). Choose **Off** to
turn checking off. New projects use English (US). The choice is saved as
`language` under `[spelling]` in the project's
[`texfolia.toml`](/settings/#texfoliatoml).

**Grammar** is on by default (`grammar` under `[spelling]`). Turn it off to
check spelling only.

The first time you open a document in an English project, your browser
downloads the checker (about 7 MB). After that, it's cached.

## Personal dictionary

Your personal dictionary applies to every project. Edit it in **Settings →
Preferences**, or add words with **Add to dictionary** in the editor. Both save
right away. A word added in lowercase also accepts its capitalized form.

Your dictionary is saved to your account and follows you to every device. The
checker itself runs in your browser, so your text isn't sent anywhere to be
checked.
