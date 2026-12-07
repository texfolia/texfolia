#![cfg_attr(not(feature = "std"), no_std)]
#![forbid(unsafe_code)]

extern crate alloc;

#[cfg(feature = "config")]
pub mod config;
pub mod diagnostics;
mod document;
#[cfg(feature = "format-prototype")]
pub mod format;
pub mod includes;
mod messages;
pub mod rules;
mod scanner;
mod suppressions;
pub mod symbols;
mod text;
mod unicode;

pub use diagnostics::{
    Diagnostic, Fix, Location, RuleLevel, TextEdit, apply_fixes, format_diagnostic,
};
pub use document::{Document, InvalidEdit, LintOptions, check_syntax, lint};
pub use includes::{IncludeDirective, SplicedFile, SplicedSegment, find_includes, lint_spliced};
pub use rules::{Category, FixKind, RULES, Rule, RuleMeta};
pub use scanner::{Delimiter, EnvironmentKind, Event, EventKind, Mode, Span};
pub use symbols::{DocumentSymbols, IncludeSymbol, OutlineItem, SymbolAt};
pub use text::Unit;
