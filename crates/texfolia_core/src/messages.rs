//! Messages and fixes for the lint rules' problems. Fixes are worked out from
//! the current text when a diagnostic is made, so a fix may look further
//! ahead than the scan that found the problem.

use alloc::{
    format,
    string::{String, ToString},
    vec,
    vec::Vec,
};

use crate::{
    Fix, Span, TextEdit, Unit,
    diagnostics::LineIndex,
    rules::Rule,
    scanner::{
        Variant,
        lint::{self, *},
    },
    text::{at, starts_with},
};

pub(crate) struct Message {
    pub message: String,
    pub fixes: Vec<Fix>,
}

struct Context<'a, U> {
    text: &'a [U],
    index: &'a LineIndex,
}

impl<U: Unit> Context<'_, U> {
    fn slice(&self, span: Span) -> String {
        U::to_string(&self.text[span.from..span.to.min(self.text.len())])
    }

    fn fix(&self, title: impl Into<String>, safe: bool, edits: &[(Span, &str)]) -> Vec<Fix> {
        vec![Fix {
            title: title.into(),
            safe,
            edits: edits
                .iter()
                .map(|(span, text)| TextEdit {
                    location: self.index.range(self.text, *span),
                    text: (*text).into(),
                })
                .collect(),
        }]
    }

    /// The command's name with its backslash.
    fn command(&self, span: Span) -> String {
        self.slice(span)
    }

    /// `whitespace` rewritten so a comment ends the line: `%` and the line
    /// break, which keeps the source's layout and adds no space.
    fn without_space(&self, span: Span) -> String {
        let gap = self.slice(span);
        match gap.find(['\r', '\n']) {
            Some(index) => format!("%{}", &gap[index..]),
            None => String::new(),
        }
    }
}

fn message(message: impl Into<String>, fixes: Vec<Fix>) -> Message {
    Message {
        message: message.into(),
        fixes,
    }
}

pub(crate) fn describe<U: Unit>(
    text: &[U],
    index: &LineIndex,
    rule: Rule,
    variant: Variant,
    span: Span,
    aux: Span,
) -> Message {
    let cx = Context { text, index };
    let point = |offset: usize| Span::new(offset, offset);
    match rule {
        Rule::UnmatchedParenthesis => match variant {
            PAREN_UNCLOSED => message("Unclosed parenthesis “(”", vec![]),
            _ => message("Unmatched closing parenthesis “)”", vec![]),
        },
        Rule::MissingArgument => {
            message(format!("{} is missing an argument", cx.command(span)), vec![])
        }
        Rule::MathModeCommand => {
            let command = cx.command(span);
            match variant {
                MODE_MATH_SYMBOL => {
                    let math = format!("${command}$");
                    message(
                        format!("{command} only works in math; write {math}"),
                        cx.fix(format!("Write {math}"), true, &[(span, &math)]),
                    )
                }
                MODE_MATH_ONLY => message(
                    format!("{command} only works in math; put it between $ and $"),
                    vec![],
                ),
                MODE_SCRIPT if command == "_" => message(
                    r"“_” only works in math; write \_ for an underscore",
                    cx.fix(r"Write \_", false, &[(span, r"\_")]),
                ),
                MODE_SCRIPT => message(
                    r"“^” only works in math; write \^{} for a caret",
                    cx.fix(r"Write \^{}", false, &[(span, r"\^{}")]),
                ),
                _ => message(format!("{command} doesn't work in math"), vec![]),
            }
        }
        Rule::UnescapedDelimiter => {
            let command = cx.command(span);
            match variant {
                MATH_DOLLAR => message(format!("{command} needs a delimiter, not $"), vec![]),
                _ => {
                    let brace = cx.slice(aux);
                    message(
                        format!(
                            r"Write {command}\{brace} for a brace; {command}{brace} reads it as a group"
                        ),
                        cx.fix(
                            format!(r"Write {command}\{brace}"),
                            true,
                            &[(point(aux.from), r"\")],
                        ),
                    )
                }
            }
        }
        Rule::AtInCommand => {
            let command = cx.command(span);
            let at_index = command[1..].find('@').map_or(command.len(), |i| i + 1);
            let (head, rest) = if at_index == 1 {
                command.split_at(2)
            } else {
                command.split_at(at_index)
            };
            message(
                format!(
                    r"{command} needs \makeatletter; without it, TeX reads {head} followed by “{rest}”"
                ),
                vec![],
            )
        }
        Rule::CommandSpace => {
            let command = cx.command(span);
            message(
                format!("{command} swallows the space after it; write {command}{{}} to keep it"),
                cx.fix(
                    format!("Add {{}} after {command}"),
                    true,
                    &[(point(span.to), "{}")],
                ),
            )
        }
        Rule::FontDeclarationArgument => {
            let command = cx.command(span);
            let mut buffer = [0; 32];
            let name = crate::text::ascii(&text[span.from + 1..span.to], &mut buffer)
                .unwrap_or_default();
            let replacement = lint::declaration(name).unwrap_or(r"\textrm");
            message(
                format!(
                    "{command} doesn't take an argument; it changes the font up to the end of the group. Use {replacement}{{…}}"
                ),
                cx.fix(format!("Use {replacement}"), false, &[(span, replacement)]),
            )
        }
        Rule::ScriptBraces => {
            let operator = cx.slice(Span::new(span.from, span.from + 1));
            let (position, verb) = if operator == "^" {
                ("raised", "raise")
            } else {
                ("lowered", "lower")
            };
            if variant == SCRIPT_PARENTHESIS {
                let open = span.to - 1;
                let fixes = match matching_parenthesis(text, open) {
                    Some(close) => {
                        let group = cx.slice(Span::new(open, close + 1));
                        cx.fix(
                            format!("Write {operator}{{{group}}}"),
                            true,
                            &[(point(open), "{"), (point(close + 1), "}")],
                        )
                    }
                    None => vec![],
                };
                return message(
                    format!(
                        "Only “(” is {position}; write {operator}{{(…)}} to {verb} all of it"
                    ),
                    fixes,
                );
            }
            let digits = cx.slice(Span::new(span.from + 1, span.to));
            let first = digits.chars().next().unwrap_or_default();
            message(
                format!("Only “{first}” is {position}; write {operator}{{{digits}}} to {verb} all of it"),
                cx.fix(
                    format!("Write {operator}{{{digits}}}"),
                    true,
                    &[(point(span.from + 1), "{"), (point(span.to), "}")],
                ),
            )
        }
        Rule::UnintendedCommand => {
            let command = cx.command(span);
            if variant == 0 {
                message(
                    r"\. puts a dot accent on the next letter; write . for a period",
                    cx.fix("Write .", true, &[(span, ".")]),
                )
            } else {
                message(
                    format!(
                        "{command} puts an accent on the next letter; write {command}{{}} for the accent alone"
                    ),
                    cx.fix(
                        format!("Write {command}{{}}"),
                        false,
                        &[(point(span.to), "{}")],
                    ),
                )
            }
        }
        Rule::IgnoredText => {
            let environment = lint::environment_name(text, aux)
                .map(|name| cx.slice(name))
                .unwrap_or_default();
            if variant == IGNORED_LINE {
                message(
                    format!(r"LaTeX drops the text after \end{{{environment}}} on its line"),
                    cx.fix(
                        "Move it to the next line",
                        true,
                        &[(Span::new(aux.to, span.from), "\n")],
                    ),
                )
            } else {
                message(r"LaTeX ignores the text after \end{document}", vec![])
            }
        }
        Rule::MixedQuotes => message(
            format!("Don't mix quotes: “{}”", cx.slice(span)),
            vec![],
        ),
        Rule::VerbatimTab => {
            let line_start = (0..span.from)
                .rev()
                .find(|&offset| matches!(at(text, offset), 10 | 13))
                .map_or(0, |offset| offset + 1);
            let mut column = U::utf16_len(&text[line_start..span.from]);
            let mut spaces = String::new();
            for _ in span.from..span.to {
                let width = 8 - column % 8;
                spaces.push_str(&" ".repeat(width));
                column += width;
            }
            message(
                "Tabs print as a single space in verbatim; use spaces",
                cx.fix("Use spaces", false, &[(span, &spaces)]),
            )
        }
        Rule::MathDoubleDash => message(
            "-- in math prints two minus signs; use one -, or write a range in text with --",
            vec![],
        ),
        Rule::FootnoteSpace => {
            let command = cx.command(aux);
            let replacement = cx.without_space(span);
            message(
                format!("Remove the space before {command}; it shows up before the footnote mark"),
                cx.fix("Remove the space", true, &[(span, &replacement)]),
            )
        }
        Rule::LabelSpace => {
            let command = cx.command(aux);
            let replacement = cx.without_space(span);
            message(
                format!(
                    "Remove the space before {command}; a page break there can put the reference on the wrong page"
                ),
                cx.fix("Remove the space", true, &[(span, &replacement)]),
            )
        }
        Rule::MathDots => {
            let what = variant & 15;
            let (replacement, text) = match what {
                MATH_DOTS_TO_CDOTS => (
                    r"\cdots",
                    r"Use \cdots between operators; \ldots sits on the baseline",
                ),
                MATH_DOTS_TO_LDOTS => (
                    r"\ldots",
                    r"Use \ldots between commas; \cdots is centered",
                ),
                _ => {
                    let replacement = match variant >> 4 {
                        0 => r"\cdots",
                        1 => r"\ldots",
                        _ => r"\dots",
                    };
                    (replacement, "")
                }
            };
            let text = if text.is_empty() {
                format!(
                    "Use {replacement} for an ellipsis in math; three periods are spaced too tightly"
                )
            } else {
                text.to_string()
            };
            message(
                text,
                cx.fix(format!("Use {replacement}"), true, &[(span, replacement)]),
            )
        }
        Rule::AbbreviationSpacing => {
            let abbreviation = cx.slice(Span::new(span.from, span.to - 1));
            let gap = cx.slice(aux);
            if variant == ABBREVIATION_TITLE {
                return message(
                    format!(
                        "Write \"{abbreviation}.~\" so the title stays with the name and the space after it isn't stretched"
                    ),
                    cx.fix("Use ~ for the space", true, &[(aux, "~")]),
                );
            }
            if variant == ABBREVIATION_TIE {
                return message(
                    format!(
                        "Write \"{abbreviation}.~\" so what follows stays with it and the space after it isn't stretched"
                    ),
                    cx.fix("Use ~ for the space", true, &[(aux, "~")]),
                );
            }
            let replacement = match gap.find(['\r', '\n']) {
                Some(index) => format!("\\{}", &gap[index..]),
                None => r"\ ".into(),
            };
            let _ = ABBREVIATION_WORD;
            message(
                format!(
                    "Write \"{abbreviation}.\\ \" so the space after it isn't stretched like the end of a sentence"
                ),
                cx.fix(r"Use \ for the space", true, &[(aux, &replacement)]),
            )
        }
        Rule::SentenceSpacing => {
            let mark = cx.slice(span);
            message(
                format!(
                    "Write \\@ before “{mark}” so TeX ends the sentence after the capital letter"
                ),
                cx.fix(r"Add \@", true, &[(point(span.from), r"\@")]),
            )
        }
        Rule::SpaceBeforePunctuation => {
            let mark = cx.slice(Span::new(span.to, span.to + 1));
            message(
                format!("Remove the space before “{mark}”"),
                cx.fix("Remove the space", true, &[(span, "")]),
            )
        }
        Rule::SpaceAroundTie => message(
            "Remove the space next to ~; together they make a double space",
            cx.fix("Remove the space", true, &[(span, "")]),
        ),
        Rule::SpacedHyphen => message(
            "Use -- for a dash between words; - is a hyphen",
            cx.fix("Use --", true, &[(span, "--")]),
        ),
        Rule::StraightDoubleQuotes => match variant {
            QUOTES_CLOSE => message(
                "Close the quotation with ''; \" doesn't match the `` that opens it",
                cx.fix("Use ''", true, &[(span, "''")]),
            ),
            QUOTES_OPEN => message(
                "Open the quotation with ``; \" doesn't match the '' that closes it",
                cx.fix("Use ``", true, &[(span, "``")]),
            ),
            _ => message(
                "Use `` and '' for quotation marks; \" prints a closing quote at both ends",
                cx.fix(
                    "Use `` and ''",
                    false,
                    &[
                        (Span::new(span.from, span.from + 1), "``"),
                        (Span::new(span.to - 1, span.to), "''"),
                    ],
                ),
            ),
        },
        Rule::OpeningQuote => {
            let quote = cx.slice(span);
            let opening = "`".repeat(quote.len());
            message(
                format!("Open the quotation with {opening}; {quote} prints a closing quote"),
                cx.fix(format!("Use {opening}"), false, &[(span, &opening)]),
            )
        }
        Rule::ClosingQuote => {
            let quote = cx.slice(span);
            let closing = "'".repeat(quote.len());
            message(
                format!("Close the quotation with {closing}; {quote} prints an opening quote"),
                cx.fix(format!("Use {closing}"), true, &[(span, &closing)]),
            )
        }
        Rule::ThreeQuotes => {
            if variant == 0 {
                message(
                    r"Three quotes run together; write ``\,` to separate them",
                    cx.fix(r"Write ``\,`", true, &[(span, r"``\,`")]),
                )
            } else {
                message(
                    r"Three quotes run together; write '\,'' or ''\,' to separate them",
                    cx.fix(r"Write '\,''", false, &[(span, r"'\,''")]),
                )
            }
        }
        Rule::AcuteAccentQuote => message(
            "Use ' for an apostrophe or quote; ´ is an accent",
            cx.fix("Use '", true, &[(span, "'")]),
        ),
        Rule::DotlessAccent => {
            let letter = cx.slice(span);
            let math = variant & 1 != 0;
            let braced = variant & 2 != 0;
            let dotless = match (math, letter.as_str()) {
                (true, "i") => r"\imath",
                (true, _) => r"\jmath",
                (false, "i") => r"\i",
                (false, _) => r"\j",
            };
            let replacement = if braced {
                dotless.to_string()
            } else {
                format!("{{{dotless}}}")
            };
            message(
                format!("Use {dotless} under an accent; {letter} keeps its dot"),
                cx.fix(format!("Use {dotless}"), true, &[(span, &replacement)]),
            )
        }
        Rule::ItalicCorrection => {
            let text = match variant {
                ITALIC_PUNCTUATION => {
                    r"Remove \/ before a period or comma; the italic letter should lean over it"
                }
                ITALIC_TWICE => r"Remove the second \/; one italic correction is enough",
                _ => r"Remove \/; the text before it isn't italic",
            };
            message(text, cx.fix(r"Remove \/", true, &[(span, "")]))
        }
        Rule::MissingItalicCorrection => message(
            r"Add \/ before } so the italic letter doesn't lean into the upright text after it",
            cx.fix(r"Add \/", true, &[(point(span.from), r"\/")]),
        ),
        Rule::TimesSymbol => message(
            r"Use $\times$ for the multiplication sign; x is a letter",
            cx.fix(r"Use $\times$", true, &[(span, r"$\times$")]),
        ),
        Rule::MathPunctuation => {
            let mark = cx.slice(span);
            if variant == PUNCTUATION_INLINE {
                message(
                    format!("Move “{mark}” after the closing math delimiter"),
                    cx.fix(
                        format!("Move “{mark}” out of math"),
                        true,
                        &[(span, ""), (point(aux.to), &mark)],
                    ),
                )
            } else {
                // Inside, before the end of the display, unless it ends with
                // a line break: the mark would get a line of its own.
                let mut end = aux.from;
                while end > 0 && matches!(at(text, end - 1), 32 | 9 | 10 | 13) {
                    end -= 1;
                }
                let safe = !(end >= 2 && starts_with(text, end - 2, b"\\\\"));
                message(
                    format!("Move “{mark}” inside the display; after it, “{mark}” starts a line"),
                    cx.fix(
                        format!("Move “{mark}” into the display"),
                        safe,
                        &[(point(end), &mark), (span, "")],
                    ),
                )
            }
        }
        Rule::DisplayMathDollars => message(
            r"Use \[ … \] for display math; $$ is plain TeX and spaces equations inconsistently",
            cx.fix(r"Use \[ … \]", true, &[(span, r"\["), (aux, r"\]")]),
        ),
        Rule::DeprecatedFontCommand => deprecated_font(&cx, variant, span, aux),
        Rule::Eqnarray => {
            let name = cx.slice(span);
            message(
                format!(
                    "{name} spaces equations badly; use {} from amsmath",
                    name.replace("eqnarray", "align")
                ),
                vec![],
            )
        }
        Rule::ObsoletePackage => {
            let name = cx.slice(span);
            let replacement = lint::obsolete_package(name.as_bytes()).unwrap_or_default();
            message(
                format!("The {name} package is obsolete; use {replacement}"),
                vec![],
            )
        }
        Rule::NumberRangeDash => message(
            "Use -- for a range of numbers; - is a hyphen",
            cx.fix("Use --", false, &[(span, "--")]),
        ),
        Rule::SpacedEmDash => message(
            "Remove the spaces around ---; em dashes are usually set without them",
            cx.fix("Remove the spaces", false, &[(aux, "---")]),
        ),
        Rule::WordEnDash => message(
            "Use - to join a compound word; -- is an en dash, for ranges and pairs of names",
            vec![],
        ),
        Rule::ScriptLetters => {
            let operator = cx.slice(Span::new(span.from, span.from + 1));
            let letters = cx.slice(aux);
            let first = letters.chars().next().unwrap_or_default();
            let position = if operator == "^" { "raised" } else { "lowered" };
            message(
                format!(
                    "Only “{first}” is {position}; write {operator}{{{letters}}} if all of it should be"
                ),
                cx.fix(
                    format!("Write {operator}{{{letters}}}"),
                    false,
                    &[(point(aux.from), "{"), (point(aux.to), "}")],
                ),
            )
        }
        Rule::DelimiterScript => message(
            format!(
                "The script applies to “{}” only; brace the whole expression, as in {{(a+b)}}^2",
                cx.slice(span)
            ),
            vec![],
        ),
        Rule::MultipleSpaces => message(
            "Several spaces print as one",
            cx.fix("Use one space", true, &[(span, " ")]),
        ),
        Rule::ParenthesisSpacing => match variant {
            PAREN_SPACE_BEFORE => message(
                "Put a space before “(”",
                cx.fix("Add a space", true, &[(point(span.from), " ")]),
            ),
            PAREN_SPACE_AFTER => message(
                "Put a space after “)”",
                cx.fix("Add a space", true, &[(point(span.to), " ")]),
            ),
            _ => message(
                "Remove the space inside the parentheses",
                cx.fix("Remove the space", true, &[(span, "")]),
            ),
        },
        Rule::QuotePunctuation => {
            let mark = cx.slice(span);
            message(
                format!("Put “{mark}” after the closing quote"),
                cx.fix(
                    format!("Move “{mark}” after the quote"),
                    false,
                    &[(span, ""), (point(aux.to), &mark)],
                ),
            )
        }
        Rule::InlineMathDollars => message(
            r"Use \( … \) for inline math",
            cx.fix(r"Use \( … \)", true, &[(span, r"\("), (aux, r"\)")]),
        ),
        Rule::TexPrimitive => message(
            format!(
                "{} is a TeX primitive; LaTeX has its own commands for this",
                cx.command(span)
            ),
            vec![],
        ),
        // These are reported by the scanner and the suppressions.
        _ => message(String::new(), vec![]),
    }
}

/// The `)` that closes the `(` at `open`, within the same math.
fn matching_parenthesis<U: Unit>(text: &[U], open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut braces = 0usize;
    let mut offset = open;
    loop {
        match at(text, offset) {
            40 if braces == 0 => depth += 1,
            41 if braces == 0 => {
                depth -= 1;
                if depth == 0 {
                    return Some(offset);
                }
            }
            123 => braces += 1,
            125 => braces = braces.checked_sub(1)?,
            36 | u32::MAX => return None,
            92 if matches!(at(text, offset + 1), 41 | 93) => return None,
            92 => offset += 1,
            10 if at(text, offset + 1) == 10 => return None,
            _ => {}
        }
        offset += 1;
    }
}

/// \bf, \it and the other LaTeX 2.09 switches.
fn deprecated_font<U: Unit>(cx: &Context<'_, U>, variant: Variant, span: Span, aux: Span) -> Message {
    let command = cx.command(span);
    let name = &command[1..];
    let (modern, math) = match name {
        "bf" => (r"\bfseries", Some(r"\mathbf")),
        "it" => (r"\itshape", Some(r"\mathit")),
        "rm" => (r"\rmfamily", Some(r"\mathrm")),
        "sf" => (r"\sffamily", Some(r"\mathsf")),
        "tt" => (r"\ttfamily", Some(r"\mathtt")),
        "sl" => (r"\slshape", None),
        _ => (r"\scshape", None),
    };
    let text_command = lint::declaration(name.as_bytes()).unwrap_or(r"\textrm");
    let in_math = variant & FONT_MATH != 0;
    let replacement = if in_math { math } else { Some(text_command) };
    let group = replacement
        .filter(|_| variant & FONT_GROUP != 0)
        .and_then(|replacement| group_fix(cx, variant, span, aux.from, replacement));
    if in_math {
        let text = match math {
            Some(math) => format!("{command} is obsolete; use {math}{{…}} in math"),
            None => format!("{command} is obsolete and has no math equivalent"),
        };
        return message(text, group.unwrap_or_default());
    }
    message(
        format!("{command} is obsolete; use {text_command}{{…}} or {modern}"),
        group.unwrap_or_else(|| cx.fix(format!("Use {modern}"), false, &[(span, modern)])),
    )
}

/// For a switch that opens its group, as in `{\bf text}`, the command form:
/// `\textbf{text}`, or `\mathrm{x}` in math. It is safe when nothing else in
/// the group or around it changes the font: then the two print the same.
fn group_fix<U: Unit>(
    cx: &Context<'_, U>,
    variant: Variant,
    command: Span,
    open: usize,
    replacement: &str,
) -> Option<Vec<Fix>> {
    let text = cx.text;
    // `^[ \t]*(?:\r?\n[ \t]*)?`
    let mut content = command.to;
    while matches!(at(text, content), 32 | 9) {
        content += 1;
    }
    if at(text, content) == 13 && at(text, content + 1) == 10 {
        content += 1;
    }
    if at(text, content) == 10 {
        content += 1;
        while matches!(at(text, content), 32 | 9) {
            content += 1;
        }
    }
    let (close, mut safe) = scan_group(text, command.to)?;
    if content >= close || close < command.to {
        return None;
    }
    // A blank line can't go in an argument.
    let mut offset = content;
    let mut lines = 0;
    while offset < close {
        match at(text, offset) {
            10 => {
                lines += 1;
                if lines == 2 {
                    return None;
                }
            }
            32 | 9 | 13 => {}
            _ => lines = 0,
        }
        offset += 1;
    }
    if variant & FONT_OUTER_UNSAFE != 0 {
        safe = false;
    }
    let start = format!("{replacement}{{");
    let fixes = if variant & FONT_ARGUMENT != 0 {
        cx.fix(
            format!("Use {replacement}{{…}}"),
            safe,
            &[
                (Span::new(command.from, content), &start),
                (Span::new(close, close), "}"),
            ],
        )
    } else {
        cx.fix(
            format!("Use {replacement}{{…}}"),
            safe,
            &[(Span::new(open, content), &start)],
        )
    };
    Some(fixes)
}

/// Finds the `}` that closes the group a font switch opens, and whether the
/// group's own children leave the font alone. `None` when the group holds
/// something an argument can't: a paragraph break, verbatim or a display.
fn scan_group<U: Unit>(text: &[U], from: usize) -> Option<(usize, bool)> {
    let mut depth = 0usize;
    let mut offset = from;
    let mut safe = true;
    loop {
        match at(text, offset) {
            u32::MAX => return None,
            37 => {
                while !matches!(at(text, offset), 10 | 13 | u32::MAX) {
                    offset += 1;
                }
                continue;
            }
            123 => depth += 1,
            125 => {
                if depth == 0 {
                    return Some((offset, safe));
                }
                depth -= 1;
            }
            36 => {
                if at(text, offset + 1) == 36 {
                    if depth == 0 {
                        return None;
                    }
                    offset += 2;
                    continue;
                }
                // Inline math: nothing in it is a child of the group.
                offset += 1;
                while !matches!(at(text, offset), 36 | u32::MAX) {
                    if at(text, offset) == 92 {
                        offset += 1;
                    }
                    offset += 1;
                }
            }
            92 => {
                let next = at(text, offset + 1);
                if matches!(next, 64..=90 | 97..=122) {
                    let mut end = offset + 2;
                    while matches!(at(text, end), 64..=90 | 97..=122) {
                        end += 1;
                    }
                    let mut buffer = [0; 32];
                    let name =
                        crate::text::ascii(&text[offset + 1..end], &mut buffer).unwrap_or_default();
                    if depth == 0 {
                        if matches!(name, b"par" | b"verb" | b"Verb" | b"lstinline" | b"begin") {
                            return None;
                        }
                        if lint::font_switch(name) {
                            safe = false;
                        }
                    }
                    offset = end;
                    continue;
                }
                if next == 91 && depth == 0 {
                    return None;
                }
                offset += 2;
                continue;
            }
            _ => {}
        }
        offset += 1;
    }
}
