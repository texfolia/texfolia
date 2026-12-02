import type { Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";

/**
 * Where each position of a visual (ProseMirror) document is in the source text
 * it was serialized to, and back. Text maps character by character; anything
 * else maps to the edges of what it wrote.
 */
export class SourceMap {
  /** Points sorted by position, then by source offset. */
  private readonly points: { pos: number; src: number; length: number }[] = [];

  /** Records that `length` characters at `pos` became the same at `src`. */
  add(pos: number, src: number, length = 0) {
    const last = this.points.at(-1);
    // Joins runs that continue one another.
    if (
      last &&
      length > 0 &&
      last.length > 0 &&
      last.pos + last.length === pos &&
      last.src + last.length === src
    ) {
      last.length += length;
      return;
    }
    this.points.push({ pos, src, length });
  }

  /**
   * The source offset of a document position. Where a position has several
   * offsets, such as between two blocks with blank lines in between, `bias`
   * picks the first (-1, the end of what is before) or the last (1, the start
   * of what is after).
   */
  toSource(pos: number, bias: -1 | 1 = 1) {
    const points = this.points;
    let index = lastAtOrBefore(points.length, (at) => points[at]!.pos <= pos);
    if (index < 0) return points[0]?.src ?? 0;
    if (bias < 0)
      while (
        index > 0 &&
        points[index - 1]!.pos === pos &&
        points[index]!.pos === pos
      )
        index--;
    const point = points[index]!;
    return point.src + Math.min(pos - point.pos, point.length);
  }

  /** The document position of a source offset. */
  toPosition(src: number) {
    const points = this.points;
    const index = lastAtOrBefore(points.length, (at) => points[at]!.src <= src);
    if (index < 0) return points[0]?.pos ?? 0;
    // Inside a text run that ends exactly here, rather than at a later mark.
    const point = points[index]!;
    const previous = points[index - 1];
    if (
      point.length === 0 &&
      previous &&
      previous.length > 0 &&
      previous.src + previous.length === src
    )
      return previous.pos + previous.length;
    return point.pos + Math.min(src - point.src, point.length);
  }
}

/** The last index for which `test` holds, when it holds for a prefix. */
function lastAtOrBefore(length: number, test: (index: number) => boolean) {
  let low = 0;
  let high = length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (test(middle)) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

/**
 * Writes source text, recording where document positions went when a map is
 * kept. Serializers call `text` for content that maps character by character,
 * and `write` for markup.
 */
export class SourceWriter {
  out = "";
  constructor(readonly map?: SourceMap) {}

  /** Writes markup, which no document position points into. */
  write(value: string) {
    this.out += value;
  }

  /** Marks that `pos` is where the output is now. */
  mark(pos: number) {
    this.map?.add(pos, this.out.length);
  }

  /** Writes `value`, which came from `length` characters at `pos`. */
  text(pos: number, value: string) {
    this.map?.add(pos, this.out.length, value.length);
    this.out += value;
  }
}

/** Calls `open` and `close` around runs of inline content with the same marks. */
export function walkInline(
  parent: ProseMirrorNode,
  start: number,
  writer: SourceWriter,
  handlers: {
    open: (mark: Mark) => void;
    close: (mark: Mark) => void;
    node: (node: ProseMirrorNode, pos: number) => void;
    /** Whether the same mark should close and reopen between two nodes. */
    split?: (
      mark: Mark,
      before: ProseMirrorNode,
      after: ProseMirrorNode,
    ) => boolean;
  },
) {
  const open: Mark[] = [];
  let previous: ProseMirrorNode | null = null;
  parent.forEach((child, offset) => {
    const pos = start + offset;
    // Keeps marks that are still active, in the order they were opened.
    let keep = 0;
    while (keep < open.length) {
      const mark = open[keep];
      if (
        !mark ||
        !mark.isInSet(child.marks) ||
        (previous && handlers.split?.(mark, previous, child))
      )
        break;
      keep++;
    }
    while (open.length > keep) {
      const mark = open.pop();
      if (mark) handlers.close(mark);
    }
    for (const mark of child.marks)
      if (!open.some((active) => active.eq(mark))) {
        handlers.open(mark);
        open.push(mark);
      }
    handlers.node(child, pos);
    previous = child;
  });
  while (open.length) {
    const mark = open.pop();
    if (mark) handlers.close(mark);
  }
  writer.mark(start + parent.content.size);
}
