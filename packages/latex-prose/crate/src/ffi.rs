//! The WebAssembly interface the TypeScript wrapper calls.
//!
//! Text goes in as UTF-16 buffers the caller fills after `alloc`, and results
//! come back in one shared `Output`, read through `out_*` before the next call.

use std::cell::RefCell;
use std::rc::Rc;

use crate::accents::decode_into;
use crate::extract::Document;
use crate::macros::{Kind, Signature, Signatures};
use crate::mask::mask_into;
use crate::output::Output;

thread_local! {
    static OUT: RefCell<Output> = RefCell::new(Output::default());
}

/// Reserves `len` UTF-16 code units for the caller to fill.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u16 {
    Box::into_raw(vec![0u16; len].into_boxed_slice()) as *mut u16
}

/// Frees a buffer from `alloc` that wasn't handed to another call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u16, len: usize) {
    drop(unsafe { take(ptr, len) });
}

unsafe fn take(ptr: *mut u16, len: usize) -> Vec<u16> {
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) }.into_vec()
}

#[unsafe(no_mangle)]
pub extern "C" fn out_numbers() -> *const u32 {
    OUT.with_borrow(|out| out.numbers.as_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn out_numbers_len() -> usize {
    OUT.with_borrow(|out| out.numbers.len())
}
#[unsafe(no_mangle)]
pub extern "C" fn out_strings() -> *const u16 {
    OUT.with_borrow(|out| out.strings.as_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn out_strings_len() -> usize {
    OUT.with_borrow(|out| out.strings.len())
}

/// Signatures for one mode, from built-in ones and a buffer (which this takes)
/// of extra ones, each `name length, name, check only, argument count, kinds`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signatures_new(check: u32, ptr: *mut u16, len: usize) -> *const Signatures {
    let data = unsafe { take(ptr, len) };
    let mut extra = Vec::new();
    let mut i = 0;
    let next = |i: &mut usize| {
        let value = data.get(*i).copied().unwrap_or(0) as usize;
        *i += 1;
        value
    };
    while i < data.len() {
        let name_len = next(&mut i);
        let name = data[i.min(data.len())..(i + name_len).min(data.len())].to_vec();
        i += name_len;
        let check_only = next(&mut i) != 0;
        let count = next(&mut i);
        let arguments = (0..count).map(|_| Kind::from_code(next(&mut i) as u16)).collect();
        extra.push((name, Signature { arguments, check_only }));
    }
    Rc::into_raw(Rc::new(Signatures::new(check != 0, &extra)))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn signatures_free(signatures: *const Signatures) {
    drop(unsafe { Rc::from_raw(signatures) });
}

/// Parses a text (taking its buffer); null if it nests too deeply.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_new(
    signatures: *const Signatures,
    ptr: *mut u16,
    len: usize,
) -> *mut Document {
    let text = unsafe { take(ptr, len) };
    let signatures = unsafe {
        Rc::increment_strong_count(signatures);
        Rc::from_raw(signatures)
    };
    match Document::new(text, signatures) {
        Ok(document) => Box::into_raw(Box::new(document)),
        Err(_) => std::ptr::null_mut(),
    }
}

/// Replaces a document's text (taking its buffer); returns 0 if it nests too
/// deeply, which leaves the document unusable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_set_text(document: *mut Document, ptr: *mut u16, len: usize) -> u32 {
    let text = unsafe { take(ptr, len) };
    unsafe { &mut *document }.set_text(text).is_ok() as u32
}

/// How many code units the last `document_set_text` parsed again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_reparsed(document: *const Document) -> usize {
    unsafe { &*document }.reparsed
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_free(document: *mut Document) {
    drop(unsafe { Box::from_raw(document) });
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_items(document: *const Document, check: u32) {
    let document = unsafe { &*document };
    OUT.with_borrow_mut(|out| {
        out.items(document.items(), document.text(), document.masked(), check != 0)
    });
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_words(document: *const Document, check: u32) {
    let document = unsafe { &*document };
    OUT.with_borrow_mut(|out| {
        out.words(document.items(), document.text(), document.masked(), check != 0)
    });
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_word_events(document: *const Document) {
    let document = unsafe { &*document };
    OUT.with_borrow_mut(|out| out.word_events(document.items()));
}

/// Masks a text (taking its buffer) into the output strings.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mask(ptr: *mut u16, len: usize) {
    let text = unsafe { take(ptr, len) };
    OUT.with_borrow_mut(|out| {
        out.clear();
        mask_into(&text, &mut out.strings);
    });
}

/// Decodes a word (taking its buffer) into the output strings, without NFC.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn decode(ptr: *mut u16, len: usize) {
    let text = unsafe { take(ptr, len) };
    OUT.with_borrow_mut(|out| {
        out.clear();
        decode_into(&text, &mut out.strings);
    });
}

/// The built-in signatures, for checking them against the TypeScript table:
/// numbers are `check only, argument count, kinds…` per macro and strings are
/// the names, NUL-separated.
#[unsafe(no_mangle)]
pub extern "C" fn builtin_signatures() {
    OUT.with_borrow_mut(|out| {
        out.clear();
        for (name, signature) in crate::macros::builtin() {
            out.strings.extend(name.encode_utf16());
            out.strings.push(0);
            out.numbers.push(signature.check_only as u32);
            out.numbers.push(signature.arguments.len() as u32);
            out.numbers.extend(signature.arguments.iter().map(|&k| k as u32));
        }
    });
}

/// A document's masked text, for tests.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_masked(document: *const Document) {
    let document = unsafe { &*document };
    OUT.with_borrow_mut(|out| {
        out.clear();
        out.strings.extend_from_slice(document.masked());
    });
}

/// A document's checkpoints as `index, items, horizon` triples, for tests.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn document_checkpoints(document: *const Document) {
    let document = unsafe { &*document };
    OUT.with_borrow_mut(|out| {
        out.clear();
        for c in document.checkpoints() {
            out.numbers.extend(c.iter().map(|&n| n as u32));
        }
    });
}
