//! Extracts the prose of LaTeX documents with source ranges.
//!
//! A port of the TypeScript `@texfolia/latex-prose` extractor. Text is handled
//! as UTF-16 code units, so ranges are JavaScript string offsets.

pub mod accents;
pub mod extract;
pub mod macros;
pub mod mask;
pub mod output;
pub mod scan;
mod tables;
pub mod unicode;

#[cfg(feature = "harper")]
pub mod grammar;

#[cfg(target_arch = "wasm32")]
mod ffi;
