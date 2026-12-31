import type { AnalyzeRequest, AnalyzeResponse, TextDelta } from "./analysis";

const updateDelayMs = 250;

interface Source {
  /** While the file is open this reads its live document, which goes on changing. */
  readonly text: string;
  open: boolean;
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
  private contents = new Map<string, Source>();
  // Paths whose text the worker has, except for what is pending.
  private sent = new Set<string>();
  // What the worker has yet to hear: these edits, or without them the whole text.
  private pending = new Map<string, TextDelta[] | undefined>();
  private paths: string[] = [];
  private known: ReadonlySet<string> = new Set();
  private main: string | undefined;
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
    if (
      main === this.main &&
      paths.length === this.paths.length &&
      paths.every((path, index) => path === this.paths[index])
    )
      return;
    const previous = this.known;
    this.revision.current++;
    this.paths = paths;
    this.known = new Set(paths);
    this.main = main;
    // The worker forgets files not in `paths`, so forget them from `sent` too.
    for (const path of previous) {
      if (this.known.has(path)) continue;
      this.sent.delete(path);
      this.contents.delete(path);
      this.pending.delete(path);
    }
    // The worker forgot the text of any path that was missing until now.
    for (const path of paths)
      if (!previous.has(path) && this.contents.has(path))
        this.pending.set(path, undefined);
    this.flush();
  }

  /** Takes a file's newest text, and the edits that led to it if they are known. */
  update(path: string, source: Source, changes?: readonly TextDelta[]) {
    const known = this.contents.get(path);
    if (known === source) return;
    this.contents.set(path, source);
    if (!changes && known && !known.open && known.text === source.text) return;
    this.revision.current++;
    const queued = this.pending.get(path);
    const canQueue = this.pending.has(path) ? queued : this.sent.has(path);
    this.pending.set(
      path,
      changes && canQueue ? [...(queued ?? []), ...changes] : undefined,
    );
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), updateDelayMs);
  }

  private start() {
    const worker = this.createWorker();
    this.worker = worker;
    this.sent.clear();
    this.pending = new Map(
      [...this.contents.keys()].map((path) => [path, undefined]),
    );
    worker.onmessage = ({ data }: MessageEvent<AnalyzeResponse>) => {
      if (this.worker === worker && data.revision === this.revision.current) {
        this.onResult?.(data);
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
    for (const [path, changes] of this.pending) {
      const source = this.contents.get(path);
      // A path that is not in the project yet is sent once it is.
      if (!this.known.has(path) || !source) continue;
      if (changes) deltas.push([path, changes]);
      else updates.push([path, source.text]);
      this.sent.add(path);
    }
    const request: AnalyzeRequest = {
      revision: this.revision.current,
      paths: this.paths,
      main: this.main,
      updates,
      ...(deltas.length > 0 && { deltas }),
    };
    this.pending.clear();
    worker.postMessage(request);
  }
}
