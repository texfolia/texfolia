import type {
  AnalyzeRequest,
  AnalyzeResponse,
  AnalyzeWorkerResponse,
  LintRules,
  TextDelta,
} from "./analysis";

const updateDelayMs = 250;

/** Computes the minimal single-span UTF-16 delta turning `prev` into `next`. */
function computeDelta(prev: string, next: string): TextDelta | null {
  if (prev === next) return null;
  const minLen = Math.min(prev.length, next.length);
  let prefix = 0;
  for (let size = 4096; size >= 8; size >>= 3) {
    while (
      prefix + size <= minLen &&
      prev.slice(prefix, prefix + size) === next.slice(prefix, prefix + size)
    ) {
      prefix += size;
    }
  }
  while (prefix < minLen && prev.charCodeAt(prefix) === next.charCodeAt(prefix))
    prefix++;
  const maxSuffix = minLen - prefix;
  let suffix = 0;
  for (let size = 4096; size >= 8; size >>= 3) {
    while (
      suffix + size <= maxSuffix &&
      prev.slice(prev.length - suffix - size, prev.length - suffix) ===
        next.slice(next.length - suffix - size, next.length - suffix)
    ) {
      suffix += size;
    }
  }
  while (
    suffix < maxSuffix &&
    prev.charCodeAt(prev.length - 1 - suffix) ===
      next.charCodeAt(next.length - 1 - suffix)
  ) {
    suffix++;
  }
  return {
    from: prefix,
    to: prev.length - suffix,
    insert: next.slice(prefix, next.length - suffix),
  };
}

/**
 * Keeps one analysis worker up to date with the project's files. Files can be
 * added, renamed and removed without restarting it; a worker that fails is
 * replaced on the next request.
 */
export class LatexAnalyzer {
  /** Counts text changes; an answer to an earlier one is dropped. */
  readonly revision = { current: 0 };
  private worker: Worker | undefined;
  private onResult: ((result: AnalyzeResponse) => void) | undefined;
  private contents = new Map<string, string>();
  // The text last sent to the active worker for each path, to emit deltas.
  private sent = new Map<string, string>();
  // Paths whose text the worker does not have yet.
  private pending = new Set<string>();
  private lastCommands: string[] = [];
  private paths: string[] = [];
  private known: ReadonlySet<string> = new Set();
  private main: string | undefined;
  private lintRules: LintRules | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private createWorker: () => Worker) {}

  /** Starts answering; nothing is sent before `setProject`. */
  open(onResult: (result: AnalyzeResponse) => void) {
    this.onResult = onResult;
  }

  close() {
    this.onResult = undefined;
    clearTimeout(this.timer);
    this.stop();
  }

  setProject(paths: string[], main: string | undefined) {
    const previous = this.known;
    this.paths = paths;
    this.known = new Set(paths);
    this.main = main;
    // The worker forgets files not in `paths`, so forget them from `sent` too.
    for (const path of this.sent.keys()) {
      if (!this.known.has(path)) this.sent.delete(path);
    }
    // The worker forgot the text of any path that was missing until now.
    for (const path of paths)
      if (!previous.has(path) && this.contents.has(path))
        this.pending.add(path);
    this.flush();
  }

  /** Lints every file again with these rules. */
  setLintRules(rules: LintRules | undefined) {
    this.lintRules = rules;
    this.revision.current++;
    this.flush();
  }

  update(path: string, text: string) {
    this.revision.current++;
    this.contents.set(path, text);
    this.pending.add(path);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), updateDelayMs);
  }

  private start() {
    const worker = this.createWorker();
    this.worker = worker;
    this.sent.clear();
    this.lastCommands = [];
    this.pending = new Set(this.contents.keys());
    worker.onmessage = ({ data }: MessageEvent<AnalyzeWorkerResponse>) => {
      if (this.worker !== worker) return;
      if (data.analysis.commands !== undefined) {
        this.lastCommands = data.analysis.commands;
      }
      if (data.revision === this.revision.current) {
        this.onResult?.({
          ...data,
          analysis: {
            ...data.analysis,
            commands: data.analysis.commands ?? this.lastCommands,
          },
        });
      }
    };
    worker.onerror = worker.onmessageerror = () => {
      if (this.worker === worker) this.stop();
    };
    return worker;
  }

  private stop() {
    this.worker?.terminate();
    this.worker = undefined;
    this.sent.clear();
  }

  private flush() {
    if (!this.onResult) return;
    clearTimeout(this.timer);
    const worker = this.worker ?? this.start();
    const updates: Array<[path: string, text: string]> = [];
    const deltas: Array<[path: string, changes: TextDelta[]]> = [];
    for (const path of this.pending) {
      const text = this.contents.get(path);
      // A path that is not in the project yet is sent once it is.
      if (!this.known.has(path) || text === undefined) continue;
      const prev = this.sent.get(path);
      if (prev !== undefined) {
        const delta = computeDelta(prev, text);
        if (delta) deltas.push([path, [delta]]);
      } else {
        updates.push([path, text]);
      }
      this.sent.set(path, text);
    }
    const request: AnalyzeRequest = {
      revision: this.revision.current,
      paths: this.paths,
      main: this.main,
      lintRules: this.lintRules,
      updates,
      ...(deltas.length > 0 && { deltas }),
    };
    this.pending.clear();
    worker.postMessage(request);
  }
}
