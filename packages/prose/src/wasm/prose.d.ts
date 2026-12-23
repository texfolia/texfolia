/* tslint:disable */
/* eslint-disable */

/**
 * A project's word count.
 */
export class Count {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Counts from `root`. `files` alternates paths and texts.
     */
    constructor(files: string[], root: string);
    /**
     * The totals, the sections and the files, in the order written above.
     */
    numbers(): Uint32Array;
    strings(): string;
}

/**
 * A LaTeX document that stays in WebAssembly memory between edits.
 */
export class ProseDocument {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The words and structure, as six numbers each: the kind, `from`, `to`,
     * the length of its string, and two that depend on the kind.
     */
    items(): Uint32Array;
    /**
     * `macros` has a macro per string: its name, then `prose` or `skip` for
     * each argument, separated by spaces.
     */
    constructor(text: Uint16Array, check: boolean, macros: string[]);
    /**
     * Replaces `from..to`, parsing again only what the edit can affect.
     */
    replace(from: number, to: number, text: Uint16Array): void;
    /**
     * The prose as runs of plain text: each one's text length, role, whether
     * it is continued, `from`, `to`, and its placeholders' count and ranges.
     */
    runs(): Uint32Array;
    /**
     * The source range, `[from, to]`, of a range of the text of a run from
     * the last `runs`.
     */
    source(run: number, from: number, to: number): Uint32Array;
    /**
     * The strings of the last `items` or `runs`.
     */
    strings(): string;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_count_free: (a: number, b: number) => void;
    readonly __wbg_prosedocument_free: (a: number, b: number) => void;
    readonly count_new: (a: number, b: number, c: number, d: number) => number;
    readonly count_numbers: (a: number, b: number) => void;
    readonly count_strings: (a: number, b: number) => void;
    readonly prosedocument_items: (a: number, b: number) => void;
    readonly prosedocument_new: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly prosedocument_replace: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly prosedocument_runs: (a: number, b: number) => void;
    readonly prosedocument_source: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly prosedocument_strings: (a: number, b: number) => void;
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
