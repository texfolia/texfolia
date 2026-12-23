use alloc::{collections::BTreeMap, string::String, vec::Vec};

use super::{Item, ProseOptions, Role};
use crate::{Document, Unit};

/// Words, counted as texcount does: the document body, without macros, math,
/// comments and verbatim text.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct WordCounts {
    pub text: usize,
    pub headers: usize,
    pub captions: usize,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WordCountSection {
    pub path: String,
    pub line: usize,
    pub title: String,
    /// The sectioning command's level, or `None` before the first one.
    pub level: Option<u8>,
    pub counts: WordCounts,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WordCountFile {
    pub path: String,
    pub counts: WordCounts,
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct WordCount {
    pub counts: WordCounts,
    pub sections: Vec<WordCountSection>,
    pub files: Vec<WordCountFile>,
}

/// Counts a project's words from its main file, following includes.
pub fn count_words<U: Unit>(files: &BTreeMap<String, Vec<U>>, root: &str) -> WordCount {
    let mut counter = Counter {
        files,
        active: true,
        visiting: Vec::new(),
        result: WordCount::default(),
    };
    counter.file(root, true);
    counter.result
}

struct Counter<'a, U> {
    files: &'a BTreeMap<String, Vec<U>>,
    /// Whether the document body is open.
    active: bool,
    visiting: Vec<String>,
    result: WordCount,
}

impl<U: Unit> Counter<'_, U> {
    fn file(&mut self, path: &str, root: bool) {
        let Some(source) = self.files.get(path) else {
            return;
        };
        if self.visiting.iter().any(|visiting| visiting == path) {
            return;
        }
        let items = Document::new(source.clone()).prose(&ProseOptions::default());
        if root {
            // Like texcount, only the body counts when the main file has one.
            self.active = !items
                .iter()
                .any(|item| matches!(item, Item::Document { .. }));
        }
        self.visiting.push(path.into());
        for item in items {
            match item {
                Item::Document { open, .. } => self.active = open,
                Item::Include { target, .. } => {
                    if let Some(target) = self.resolve(path, &target) {
                        self.file(&target, false);
                    }
                }
                Item::Section {
                    line, level, title, ..
                } if self.active => self.result.sections.push(WordCountSection {
                    path: path.into(),
                    line,
                    title,
                    level: Some(level),
                    counts: WordCounts::default(),
                }),
                Item::Word { role, preamble, .. } if self.active || preamble => {
                    self.add(path, role);
                }
                Item::Abstract { .. } if self.active => self.add(path, Role::Headers),
                _ => {}
            }
        }
        self.visiting.pop();
    }

    fn add(&mut self, path: &str, role: Role) {
        if role == Role::Uncounted {
            return;
        }
        if self.result.sections.is_empty() {
            self.result.sections.push(WordCountSection {
                path: path.into(),
                line: 1,
                title: "Front matter".into(),
                level: None,
                counts: WordCounts::default(),
            });
        }
        let files = &mut self.result.files;
        let file = files.iter().position(|file| file.path == path);
        let file = file.unwrap_or_else(|| {
            files.push(WordCountFile {
                path: path.into(),
                counts: WordCounts::default(),
            });
            files.len() - 1
        });
        for counts in [
            &mut self.result.counts,
            &mut self.result.sections.last_mut().unwrap().counts,
            &mut files[file].counts,
        ] {
            *match role {
                Role::Headers => &mut counts.headers,
                Role::Captions => &mut counts.captions,
                _ => &mut counts.text,
            } += 1;
        }
    }

    /// Finds an include's file from the project's root or the including
    /// file's folder, with or without `.tex`.
    fn resolve(&self, from: &str, target: &str) -> Option<String> {
        let folder = from.rsplit_once('/').map_or("", |(folder, _)| folder);
        [target, &alloc::format!("{folder}/{target}")]
            .into_iter()
            .find_map(|path| {
                let mut parts = Vec::new();
                for part in path.split('/') {
                    match part {
                        "" | "." => {}
                        ".." => {
                            parts.pop();
                        }
                        _ => parts.push(part),
                    }
                }
                let path = parts.join("/");
                [path.clone(), path + ".tex"]
                    .into_iter()
                    .find(|path| self.files.contains_key(path))
            })
    }
}
