use std::{env, fs};
use texfolia_core::{Document, EventKind};
fn main() {
    let mut counts = std::collections::BTreeMap::new();
    for p in env::args().skip(1) {
        let t = String::from_utf8_lossy(&fs::read(p).unwrap()).into_owned();
        let d = Document::new(t.into_bytes());
        for e in d.events() {
            let k = match e.kind { EventKind::Command => "cmd", EventKind::Text => "text", EventKind::Number => "num", EventKind::Punctuation => "punct", EventKind::Operator => "op", EventKind::Comment => "comment", EventKind::GroupStart{..} => "gs", EventKind::GroupEnd{..} => "ge", _ => "other" };
            *counts.entry(k).or_insert(0usize) += 1;
        }
    }
    println!("{counts:?}");
}
