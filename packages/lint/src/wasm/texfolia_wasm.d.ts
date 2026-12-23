/* tslint:disable */
/* eslint-disable */

/**
 * A LaTeX document that stays in WebAssembly memory between edits.
 */
export class LatexDocument {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Return Diagnostic[] as JSON. The caller can decode it in its own realm.
     */
    diagnostics(rules?: string | null, path?: string | null): string;
    /**
     * The edits that apply the first eligible fix of each problem, as JSON
     * `[{ from, to, text }]` in UTF-16 offsets sorted by position.
     */
    fixEdits(rules: string | null | undefined, path: string | null | undefined, unsafe_fixes: boolean): string;
    /**
     * Create an incremental document that retains the event stream for symbol & outline extraction.
     */
    static forAnalysis(text: Uint16Array): LatexDocument;
    constructor(text: Uint16Array);
    /**
     * Return diagnostics with UTF-16 `from`/`to` offsets on both diagnostics and fix edits.
     */
    offsetDiagnostics(rules?: string | null, path?: string | null): string;
    /**
     * Return syntax diagnostics with UTF-16 `from`/`to` offsets.
     */
    offsetSyntaxDiagnostics(rules?: string | null, path?: string | null): string;
    /**
     * Pack Diagnostic[] into internal flat numeric + string buffers.
     * Returns the number of diagnostics. When 0, no buffers need to be read.
     */
    packDiagnostics(rules?: string | null, path?: string | null): number;
    packOffsetDiagnostics(rules?: string | null, path?: string | null): number;
    packOffsetSyntaxDiagnostics(rules?: string | null, path?: string | null): number;
    packSyntaxDiagnostics(rules?: string | null, path?: string | null): number;
    /**
     * Flat numeric fields from the last `pack*Diagnostics` call.
     */
    packedNumbers(): Uint32Array;
    /**
     * Concatenated strings from the last `pack*Diagnostics` call, indexed by UTF-16 lengths.
     */
    packedStrings(): string;
    /**
     * Edit by UTF-16 offsets, including for strings with unpaired surrogates.
     */
    replace(from: number, to: number, text: Uint16Array): void;
    scannedUnits(): number;
    /**
     * Update the document to `text` using a minimal common-prefix/suffix incremental edit.
     */
    setText(text: Uint16Array): void;
    /**
     * Extract project-analysis symbols and outline markers as JSON.
     */
    symbols(): string;
    syntaxDiagnostics(rules?: string | null, path?: string | null): string;
}

/**
 * Lint and apply fixes until none apply, at most ten rounds. Returns
 * `{ output, fixed, diagnostics }` as JSON.
 */
export function fix(text: string, rules: string | null | undefined, path: string | null | undefined, unsafe_fixes: boolean): string;

/**
 * Lint a spliced multi-file buffer in a single pass, attributing diagnostics
 * and fixes back to their originating files.
 *
 * `segments` is a flat array of 4-tuples: `[file_index, combined_from, combined_to, file_offset, ...]`.
 * Empty strings in `file_paths` and `file_rules` mean `None`.
 */
export function lintSpliced(combined: string, segments: Uint32Array, file_texts: string[], file_paths: string[], file_rules: string[]): string;

/**
 * Read a texfolia.toml as the CLI and language server do. Returns
 * `{ config?, diagnostics }` as JSON.
 */
export function parseConfig(text: string, path?: string | null): string;

/**
 * The syntax tree of a document as eight numbers per node, in source order
 * and parents first: its kind, its span, the span inside its delimiters, the
 * span of its name, and the index of the first node after its descendants.
 */
export function parseSyntax(text: Uint16Array): Uint32Array;

export function rules(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_latexdocument_free: (a: number, b: number) => void;
    readonly fix: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly latexdocument_diagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_fixEdits: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly latexdocument_forAnalysis: (a: number, b: number) => number;
    readonly latexdocument_new: (a: number, b: number) => number;
    readonly latexdocument_offsetDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_offsetSyntaxDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_packDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_packOffsetDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_packOffsetSyntaxDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_packSyntaxDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_packedNumbers: (a: number, b: number) => void;
    readonly latexdocument_packedStrings: (a: number, b: number) => void;
    readonly latexdocument_replace: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_setText: (a: number, b: number, c: number, d: number) => void;
    readonly latexdocument_symbols: (a: number, b: number) => void;
    readonly latexdocument_syntaxDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly lintSpliced: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => void;
    readonly parseConfig: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly parseSyntax: (a: number, b: number, c: number) => void;
    readonly rules: (a: number) => void;
    readonly latexdocument_scannedUnits: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
