#![cfg_attr(not(feature = "std"), no_std)]
#![forbid(unsafe_code)]

extern crate alloc;

#[cfg(feature = "config")]
pub mod config;
pub mod diagnostics;
mod document;
mod messages;
pub mod rules;
mod scanner;
mod suppressions;
mod text;
mod unicode;

pub use diagnostics::{Diagnostic, Fix, RuleLevel, TextEdit, apply_fixes};
pub use document::{Document, InvalidEdit, LintOptions, check_syntax, lint};
pub use rules::{Category, FixKind, RULES, Rule, RuleMeta};
pub use scanner::{Delimiter, EnvironmentKind, Event, EventKind, Mode, Span};
pub use text::Unit;
