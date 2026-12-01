import { core } from "./wasm/core.js";

/** The exports of the latex-prose WebAssembly module. */
export type Exports = {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  out_numbers(): number;
  out_numbers_len(): number;
  out_strings(): number;
  out_strings_len(): number;
  signatures_new(check: number, ptr: number, len: number): number;
  signatures_free(signatures: number): void;
  document_new(signatures: number, ptr: number, len: number): number;
  document_set_text(document: number, ptr: number, len: number): number;
  document_reparsed(document: number): number;
  document_free(document: number): void;
  document_items(document: number, check: number): void;
  document_words(document: number, check: number): void;
  document_word_events(document: number): void;
  mask(ptr: number, len: number): void;
  decode(ptr: number, len: number): void;
  builtin_signatures(): void;
};

let instance: Exports | undefined;

function decodeBase64(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Loads the WebAssembly module. Calling it is optional: the first call to any
 * function compiles the module embedded in this package. Cloudflare Workers
 * can't compile WebAssembly at runtime, so there, import
 * `@texfolia/latex-prose/latex_prose.wasm` and pass the module here first.
 */
export function initLatexProse(module?: WebAssembly.Module) {
  if (instance && !module) return;
  const compiled = module ?? new WebAssembly.Module(decodeBase64(core));
  instance = new WebAssembly.Instance(compiled, {})
    .exports as unknown as Exports;
}

export function wasm(): Exports {
  if (!instance) initLatexProse();
  return instance as Exports;
}

/** Copies `text` into a new buffer in the module, which the callee takes. */
export function put(text: string): [number, number] {
  const exports = wasm();
  const len = text.length;
  const ptr = exports.alloc(len);
  const view = new Uint16Array(exports.memory.buffer, ptr, len);
  for (let i = 0; i < len; i++) view[i] = text.charCodeAt(i);
  return [ptr, len];
}

/** Copies a list of UTF-16 code units into a new buffer in the module. */
export function putCodes(codes: readonly number[]): [number, number] {
  const exports = wasm();
  const ptr = exports.alloc(codes.length);
  new Uint16Array(exports.memory.buffer, ptr, codes.length).set(codes);
  return [ptr, codes.length];
}

/** The numbers of the last call's output. Valid until the next call. */
export function outNumbers() {
  const exports = wasm();
  return new Uint32Array(
    exports.memory.buffer,
    exports.out_numbers(),
    exports.out_numbers_len(),
  );
}

/** The strings of the last call's output. Valid until the next call. */
export function outStrings() {
  const exports = wasm();
  return new Uint16Array(
    exports.memory.buffer,
    exports.out_strings(),
    exports.out_strings_len(),
  );
}

const utf16 = new TextDecoder("utf-16le");

/** Decodes UTF-16 code units exactly, lone surrogates included. */
export function decodeCodes(codes: Uint16Array) {
  if (codes.length > 64) {
    const text = utf16.decode(codes);
    // TextDecoder replaces lone surrogates; fall back when it may have.
    if (!text.includes("�")) return text;
  }
  let text = "";
  for (let i = 0; i < codes.length; i += 4096)
    text += String.fromCharCode(...codes.subarray(i, i + 4096));
  return text;
}
