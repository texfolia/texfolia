/* tslint:disable */
/* eslint-disable */

/**
 * Formats LaTeX with one set of options.
 */
export class Formatter {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The formatted text.
     */
    format(text: string): string;
    /**
     * The edits that format `text`, as `[from, to, end]` triples in UTF-16
     * units: replace `from..to` with `inserted().slice(start, end)`, where
     * `start` is the previous edit's `end` (0 for the first). Sorted and
     * disjoint.
     */
    formatEdits(text: string): Uint32Array;
    /**
     * The replacement texts of the last `formatEdits`, one after another.
     */
    inserted(): string;
    /**
     * The `[fmt]` options. `lists`, `verbatims` and `noIndentEnvs` add to
     * the defaults; `wrapChars` replaces them unless it is empty.
     */
    constructor(wrap: boolean, wraplen: number, wrapmin: number | null | undefined, tabsize: number, tabs: boolean, format_tables: boolean, lists: string[], verbatims: string[], no_indent_envs: string[], wrap_chars: string);
    /**
     * The last call's warnings, one per line: the line number (from 1), a
     * tab, and the message.
     */
    warnings(): string;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_formatter_free: (a: number, b: number) => void;
    readonly formatter_format: (a: number, b: number, c: number, d: number) => void;
    readonly formatter_formatEdits: (a: number, b: number, c: number, d: number) => void;
    readonly formatter_inserted: (a: number, b: number) => void;
    readonly formatter_new: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number) => number;
    readonly formatter_warnings: (a: number, b: number) => void;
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
