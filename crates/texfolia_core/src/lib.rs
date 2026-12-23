#![cfg_attr(not(feature = "std"), no_std)]
#![forbid(unsafe_code)]

extern crate alloc;

#[cfg(feature = "config")]
pub mod config;
pub mod diagnostics;
mod document;
pub mod format;
pub mod includes;
mod messages;
pub mod prose;
pub mod rules;
mod scanner;
mod suppressions;
pub mod symbols;
pub mod syntax;
mod text;
mod unicode;

pub use diagnostics::{
    Diagnostic, Fix, Location, RuleLevel, TextEdit, apply_fixes, format_diagnostic,
    sort_diagnostics,
};
pub use document::{Document, FixRun, InvalidEdit, LintOptions, check_syntax, fix, lint};
pub use includes::{IncludeDirective, SplicedFile, SplicedSegment, find_includes, lint_spliced};
pub use rules::{Category, FixKind, RULES, Rule, RuleMeta};
pub use scanner::{Delimiter, EnvironmentKind, Event, EventKind, Mode, Span};
pub use symbols::{DocumentSymbols, IncludeSymbol, OutlineItem, SymbolAt};
pub use syntax::{SyntaxKind, SyntaxNode};
pub use text::Unit;
