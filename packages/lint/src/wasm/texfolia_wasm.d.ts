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
     * Edit by UTF-16 offsets, including for strings with unpaired surrogates.
     */
    replace(from: number, to: number, text: Uint16Array): void;
    scannedUnits(): number;
    syntaxDiagnostics(rules?: string | null, path?: string | null): string;
}

/**
 * Read a texfolia.toml as the CLI and language server do. Returns
 * `{ config?, diagnostics }` as JSON.
 */
export function parseConfig(text: string, path?: string | null): string;

export function rules(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_latexdocument_free: (a: number, b: number) => void;
    readonly latexdocument_diagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_new: (a: number, b: number) => number;
    readonly latexdocument_offsetDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_offsetSyntaxDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_replace: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly latexdocument_syntaxDiagnostics: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly parseConfig: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly rules: (a: number) => void;
    readonly latexdocument_scannedUnits: (a: number) => number;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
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
