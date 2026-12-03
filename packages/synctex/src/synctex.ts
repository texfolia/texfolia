import { isBox, Kind, type Nodes, type Page } from "./nodes.js";

/**
 * A box in the PDF, in PDF points (1/72 in) from the top left of the
 * unrotated page, and the source line that produced it.
 */
export type SyncTexBox = {
  /** The input's name, as `resolveInput` returned it. */
  path: string;
  /** The 1-based source line. */
  line: number;
  /** The 1-based PDF page. */
  page: number;
  /** The left edge. */
  x: number;
  /** The top edge. */
  y: number;
  width: number;
  /** From the top edge to the bottom of the box's depth. */
  height: number;
};

export type InverseSearchOptions = {
  /**
   * How far the point may be, in PDF points, from the box of the node found,
   * before `inverse` returns `null` instead. By default there is no limit, as
   * with the `synctex` command line tool.
   */
  maxDistance?: number;
};

type Data = {
  names: string[];
  pages: number[];
  /** Node index where each page starts, then the node count. */
  pageStarts: number[];
  /** PDF points per scaled point, including magnification. */
  unit: number;
  offsetX: number;
  offsetY: number;
  /** In scaled points: a box this large ends the climb in #visibleBox. */
  bound: number;
  nodes: Nodes;
};

type LineIndex = {
  /** Where each file's runs start, then the number of runs. */
  starts: Uint32Array;
  /** Each run's first node. */
  runs: Uint32Array;
  /** Each run's line. */
  lines: Int32Array;
};

const INT_MAX = 2 ** 31 - 1;
const NONE = { node: -1, distance: INT_MAX };
type Hit = { h: number; v: number };
type Near = { node: number; distance: number };

// Decoded pages kept for the next searches.
const CACHED_PAGES = 8;

/**
 * The nodes of a SyncTeX file. Query it with `forward` (source to PDF) and
 * `inverse` (PDF to source).
 *
 * Searches decode the pages they look at into flat columns and keep the last
 * few, so that searches on the same pages, as when following the cursor,
 * don't decode them again.
 */
export class SyncTex {
  readonly #data: Data;
  readonly #n: Nodes;
  readonly #fileIds = new Map<string, number>();
  readonly #pageIds = new Map<number, number>();
  // Built on the first forward search.
  #index: LineIndex | null = null;
  // By page index, most recently used last.
  readonly #pages = new Map<number, Page>();
  #lastPage: Page | null = null;
  #lastAt = -1;

  /**
   * Use `parseSyncTex` or `readSyncTex`.
   * @internal
   */
  constructor(data: Data) {
    this.#data = data;
    this.#n = data.nodes;
    data.names.forEach((name, id) => this.#fileIds.set(name, id));
    data.pages.forEach((page, at) => {
      if (!this.#pageIds.has(page)) this.#pageIds.set(page, at);
    });
  }

  /** The names of the known inputs, in the order TeX opened them. */
  get files(): readonly string[] {
    return this.#data.names;
  }

  /** The page numbers in the file. */
  get pages(): readonly number[] {
    return this.#data.pages;
  }

  /** The number of nodes kept. */
  get size() {
    return this.#n.count;
  }

  /**
   * The boxes in the PDF that hold a source line, by page, with the box that
   * holds most of the line first on each page. A line with no output, such as
   * a blank line or a comment, takes the closest line after or before it that
   * has some, trying the following line first. Empty for unknown files.
   *
   * Follows the reference parser: each node from the line contributes the
   * box around it, usually a line of text, and empty vertical boxes count
   * only when the line has nothing else.
   */
  forward(path: string, line: number): SyncTexBox[] {
    const file = this.#fileIds.get(path);
    if (file === undefined) return [];
    const { starts, lines } = this.#lineIndex();
    const first = starts[file]!;
    const end = starts[file + 1]!;
    if (first === end) return [];
    const lowerBound = (target: number) => {
      let low = first;
      let high = end;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (lines[middle]! < target) low = middle + 1;
        else high = middle;
      }
      return low;
    };
    const n = this.#n;
    // Same sequence as the reference: line, +1, -1, +2, -2, … 100 tries.
    line = Math.min(line, lines[end - 1]!);
    for (let offset = 0, tries = 0; tries < 100; tries++) {
      const target = line + offset;
      offset = offset > 0 ? -offset : -offset + 1;
      if (target < 1) continue;
      const at = lowerBound(target);
      if (at === end || lines[at] !== target) continue;
      const matches = this.#lineNodes(at, end, target);
      const leaves = matches.filter((node) => !isBox(n.kind(node)));
      // Each box once, by page, then the box holding most of the line first.
      const counts = new Map<number, number>();
      const pageOf = new Map<number, number>();
      let page: Page | null = null;
      let pageAt = -1;
      // Nodes in the same box show the same box.
      let lastParent = -2;
      let lastBox = -1;
      for (const node of leaves.length ? leaves : matches) {
        if (!page || node < page.start || node >= page.start + page.count) {
          pageAt = this.#pageIndex(node);
          page = this.#page(pageAt);
          lastParent = -2;
        }
        const local = node - page.start;
        let box: number;
        if (isBox(page.kind[local]!)) box = this.#visibleBox(page, local);
        else {
          if (page.parent[local] !== lastParent) {
            lastParent = page.parent[local]!;
            lastBox = this.#visibleBox(page, local);
          }
          box = lastBox;
        }
        if (box < 0) continue;
        const key = page.start + box;
        const seen = counts.get(key);
        if (seen === undefined) {
          counts.set(key, 1);
          pageOf.set(key, pageAt);
        } else counts.set(key, seen + 1);
      }
      return [...counts.keys()]
        .sort(
          (a, b) =>
            pageOf.get(a)! - pageOf.get(b)! ||
            counts.get(b)! - counts.get(a)! ||
            a - b,
        )
        .map((box) => {
          const page = this.#page(pageOf.get(box)!);
          return this.#box(page, box - page.start, file, target);
        });
    }
    return [];
  }

  // The searchable nodes of the runs from `at` in the line index that have
  // the target line, in document order.
  #lineNodes(at: number, end: number, target: number) {
    const { runs, lines } = this.#index!;
    const n = this.#n;
    const count = n.count;
    const matches: number[] = [];
    for (let r = at; r < end && lines[r] === target; r++) {
      const start = runs[r]!;
      for (let i = start; i < count && (i === start || !n.runStart(i)); i++)
        if (this.#searchable(i)) matches.push(i);
    }
    return matches;
  }

  /**
   * The source line at a point on a page, in PDF points from the top left of
   * the unrotated page, or `null` when the page has no nodes or the node
   * found is in an unknown file. The box returned is the one around the node
   * found, usually its line of text.
   *
   * Follows the reference parser: it looks for the smallest horizontal box
   * containing the point, then for the closest nodes to its left and right,
   * and prefers the smaller line number. When no box contains the point, it
   * takes the closest node on the page.
   */
  inverse(
    page: number,
    x: number,
    y: number,
    { maxDistance = Infinity }: InverseSearchOptions = {},
  ): SyncTexBox | null {
    const at = this.#pageIds.get(page);
    if (at === undefined) return null;
    const p = this.#page(at);
    if (!p.count) return null;
    const { unit, offsetX, offsetY } = this.#data;
    const hit = {
      h: Math.trunc((x - offsetX) / unit),
      v: Math.trunc((y - offsetY) / unit),
    };
    const candidates = this.#editQuery(p, hit);
    const found = candidates.find((node) => node >= 0 && p.file[node]! >= 0);
    if (found === undefined) return null;
    const box = this.#visibleBox(p, found);
    const result = this.#box(p, box, p.file[found]!, p.line[found]!);
    const dx = Math.max(result.x - x, 0, x - result.x - result.width);
    const dy = Math.max(result.y - y, 0, y - result.y - result.height);
    return Math.hypot(dx, dy) <= maxDistance ? result : null;
  }

  // The page at an index, decoded.
  #page(at: number): Page {
    if (at === this.#lastAt) return this.#lastPage!;
    let page = this.#pages.get(at);
    if (page) this.#pages.delete(at);
    else {
      // Reuse the least recently used page's memory.
      let spare: Page | undefined;
      if (this.#pages.size >= CACHED_PAGES) {
        const [oldest, old] = this.#pages.entries().next().value!;
        this.#pages.delete(oldest);
        spare = old;
      }
      const { pageStarts } = this.#data;
      page = this.#n.page(pageStarts[at]!, pageStarts[at + 1]!, spare);
    }
    this.#pages.set(at, page);
    this.#lastAt = at;
    this.#lastPage = page;
    return page;
  }

  // synctex_iterator_new_edit: the nodes found, best first. Like everything
  // below, it works on one page, numbering its nodes from 0.
  #editQuery(p: Page, hit: Hit): number[] {
    let node = -1;
    let left: Near = NONE;
    let right: Near = { node: -1, distance: 0 };
    const hboxes = hboxOrder(p);
    let containing = 0;
    while (containing < hboxes.length && !inBox(p, hit, hboxes[containing]!))
      containing++;
    if (containing < hboxes.length) {
      node = hboxes[containing]!;
      for (let k = containing + 1; k < hboxes.length; k++)
        if (inBox(p, hit, hboxes[k]!)) node = smallest(p, hboxes[k]!, node);
      node = deepestContainer(p, hit, node);
      ({ left, right } = closestChildren(p, hit, node));
    } else {
      left = closestDeepChild(p, hit, 0, p.count);
      right = { node: -1, distance: 0 };
    }
    if (right.node >= 0 && left.node >= 0) {
      const { file, line } = p;
      if (
        file[right.node] !== file[left.node] ||
        line[right.node] !== line[left.node]
      ) {
        if (
          line[right.node]! < line[left.node]! ||
          (line[right.node] === line[left.node] &&
            left.distance > right.distance)
        )
          [left, right] = [right, left];
        return [left.node, right.node];
      }
      return [left.distance > right.distance ? right.node : left.node];
    }
    if (right.node >= 0) return [right.node];
    return [left.node >= 0 ? left.node : node];
  }

  // _synctex_node_box_visible: the box to show for a node. From the box
  // around it, climb enclosing horizontal boxes while their mean line stays
  // within one line, stopping at the first that is large.
  #visibleBox(p: Page, node: number) {
    if (!isBox(p.kind[node]!)) node = p.parent[node]!;
    if (node < 0) return node;
    const { bound } = this.#data;
    const mean = meanLine(p, node);
    for (
      let parent = p.parent[node]!;
      parent >= 0;
      parent = p.parent[parent]!
    ) {
      if (p.kind[parent] !== Kind.HBox) continue;
      if (Math.abs(mean - p.mean[parent]!) > 1) return node;
      if (
        p.boxWidth[parent]! > bound ||
        p.boxHeight[parent]! + p.boxDepth[parent]! > bound
      )
        return parent;
      node = parent;
    }
    return node;
  }

  #pageIndex(node: number) {
    const { pageStarts } = this.#data;
    let low = 0;
    let high = pageStarts.length - 2;
    while (low < high) {
      const middle = (low + high + 1) >>> 1;
      if (pageStarts[middle]! <= node) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  #box(p: Page, box: number, file: number, line: number): SyncTexBox {
    const { unit, offsetX, offsetY, names, pages } = this.#data;
    const width = p.width[box]!;
    const height = Math.abs(p.height[box]!);
    return {
      path: names[file]!,
      line,
      page: pages[this.#pageIndex(p.start)]!,
      x: (width < 0 ? p.h[box]! + width : p.h[box]!) * unit + offsetX,
      y: (p.v[box]! - height) * unit + offsetY,
      width: Math.abs(width) * unit,
      height: (height + Math.abs(p.depth[box]!)) * unit,
    };
  }

  // Runs of nodes with the same file and line that line searches can find,
  // sorted by file, line, then document order: their first nodes and lines,
  // and where each file starts.
  #lineIndex(): LineIndex {
    if (this.#index) return this.#index;
    const n = this.#n;
    const files = this.#data.names.length;
    const { runFiles, runLines, runWords, count } = n;
    // The first node of every run from a known file with a searchable node,
    // by run, or -1.
    const first = new Int32Array(runFiles.length).fill(-1);
    let run = 0;
    for (let word = 0; word < runWords.length; word++)
      for (let bits = runWords[word]!; bits; bits &= bits - 1, run++) {
        if (runFiles[run]! < 0) continue;
        const start = word * 32 + 31 - Math.clz32(bits & -bits);
        // Usually the first node; otherwise one of the rest of the run.
        for (let i = start; i < count && (i === start || !n.runStart(i)); i++)
          if (this.#searchable(i)) {
            first[run] = start;
            break;
          }
      }
    // Each file's runs, then sorted by line, keeping document order.
    const starts = new Uint32Array(files + 1);
    let low = INT_MAX;
    let high = -INT_MAX;
    for (let r = 0; r < first.length; r++)
      if (first[r]! >= 0) {
        starts[runFiles[r]! + 1]!++;
        low = Math.min(low, runLines[r]!);
        high = Math.max(high, runLines[r]!);
      }
    for (let f = 0; f < files; f++) starts[f + 1]! += starts[f]!;
    const ids = new Uint32Array(starts[files]!);
    const lines = new Int32Array(ids.length);
    // TeX numbers lines densely, so a counting sort over (file, line) does,
    // unless a file is damaged; then sort.
    const span = high - low + 1;
    if (ids.length && span * files <= 4 * ids.length + 65536) {
      const slots = new Uint32Array(files * span + 1);
      for (let r = 0; r < first.length; r++)
        if (first[r]! >= 0)
          slots[runFiles[r]! * span + runLines[r]! - low + 1]!++;
      for (let k = 0; k < files * span; k++) slots[k + 1]! += slots[k]!;
      for (let r = 0; r < first.length; r++)
        if (first[r]! >= 0)
          ids[slots[runFiles[r]! * span + runLines[r]! - low]!++] = r;
    } else {
      const next = starts.slice(0, files);
      for (let r = 0; r < first.length; r++)
        if (first[r]! >= 0) ids[next[runFiles[r]!]!++] = r;
      for (let f = 0; f < files; f++)
        ids
          .subarray(starts[f], starts[f + 1])
          .sort((a, b) => runLines[a]! - runLines[b]! || a - b);
    }
    const runs = new Uint32Array(ids.length);
    for (let k = 0; k < ids.length; k++) {
      runs[k] = first[ids[k]!]!;
      lines[k] = runLines[ids[k]!]!;
    }
    return (this.#index = { starts, runs, lines });
  }

  // The nodes that the reference parser lists by line ("friends"): not void
  // boxes or boxes with contents, and a box's leading boundary only while it
  // has the box's line. The caller checks the file.
  #searchable(i: number) {
    const n = this.#n;
    if (n.hidden(i)) return false;
    switch (n.kind(i)) {
      case Kind.HBox:
      case Kind.VoidHBox:
      case Kind.VoidVBox:
        return false;
      case Kind.VBox:
        return n.end(i) === i + 1;
      case Kind.BoxBoundary:
        // The leading boundary has the box's file, so it has the box's line
        // while it is in the box's run.
        return n.parent(i) === i - 1 && !n.runStart(i);
    }
    return true;
  }
}

// A page's horizontal boxes in the order the reference lists them: the last
// to close first.
function hboxOrder(p: Page) {
  if (p.hboxes) return p.hboxes;
  const list: number[] = [];
  for (let i = 0; i < p.count; i++) if (p.kind[i] === Kind.HBox) list.push(i);
  const end = p.end;
  return (p.hboxes = Int32Array.from(list).sort(
    (a, b) => end[b]! - end[a]! || a - b,
  ));
}

function meanLine(p: Page, node: number) {
  if (p.kind[node] === Kind.HBox) return p.mean[node]!;
  const parent = p.parent[node]!;
  return parent >= 0 && p.kind[parent] === Kind.HBox
    ? p.mean[parent]!
    : p.line[node]!;
}

// _synctex_smallest_container_v2
function smallest(p: Page, a: number, b: number) {
  const height = (i: number) => Math.abs(p.height[i]!) + Math.abs(p.depth[i]!);
  const areaA = height(a) * Math.abs(p.width[a]!);
  const areaB = height(b) * Math.abs(p.width[b]!);
  if (areaA !== areaB) return areaA < areaB ? a : b;
  if (height(a) !== height(b)) return height(a) < height(b) ? a : b;
  return a;
}

// _synctex_eq_deepest_container_v2
function deepestContainer(p: Page, hit: Hit, node: number): number {
  const end = p.end;
  if (node < 0 || end[node] === node + 1) return -1;
  for (let child = node + 1; child < end[node]!; child = end[child]!)
    if (inBox(p, hit, child)) {
      const deep = deepestContainer(p, hit, child);
      if (deep >= 0) return deep;
    }
  if (p.kind[node] === Kind.VBox) {
    let best: Near = NONE;
    for (let child = node + 1; child < end[node]!; child = end[child]!)
      if (end[child]! > child + 1) {
        const distance = pointDistance(p, hit, child);
        if (distance <= best.distance) best = { node: child, distance };
      }
    if (best.node >= 0) return best.node;
  }
  return inBox(p, hit, node) ? node : -1;
}

// _synctex_eq_deepest_container_v3
function deepestContainer3(p: Page, hit: Hit, node: number): Near {
  const end = p.end;
  if (end[node] === node + 1) return NONE;
  for (let child = node + 1; child < end[node]!; child = end[child]!) {
    const deep = deepestContainer3(p, hit, child);
    if (deep.node >= 0) return deep;
  }
  if (p.kind[node] === Kind.VBox) {
    let best: Near = NONE;
    for (let child = node + 1; child < end[node]!; child = end[child]!)
      if (end[child]! > child + 1) {
        const distance = pointDistance(p, hit, child);
        if (distance < best.distance) best = { node: child, distance };
      }
    if (best.node >= 0) return best;
  }
  return inBox(p, hit, node) ? { node, distance: 0 } : NONE;
}

// _synctex_eq_get_closest_children_in_box_v2. The reference's version for
// vertical boxes never finds anything, so neither does this one.
function closestChildren(
  p: Page,
  hit: Hit,
  node: number,
): { left: Near; right: Near } {
  const { end, file, line } = p;
  let left: Near = NONE;
  let right: Near = NONE;
  if (node < 0 || end[node] === node + 1 || p.kind[node] !== Kind.HBox)
    return { left, right };
  const better = (current: Near, child: number) =>
    current.node >= 0 &&
    file[current.node] === file[child] &&
    line[current.node]! > line[child]!;
  for (let child = node + 1; child < end[node]!; child = end[child]!) {
    const distance = hDistance(p, hit, child);
    if (distance > 0) {
      if (
        right.distance > distance ||
        (right.distance === distance && better(right, child))
      )
        right = { node: child, distance };
    } else if (distance === 0) {
      if (end[child]! > child + 1) return closestChildren(p, hit, child);
      left = { node: child, distance: 0 };
    } else if (
      left.distance > -distance ||
      (left.distance === -distance && better(left, child))
    )
      left = { node: child, distance: -distance };
  }
  const narrow = (near: Near): Near => {
    if (near.node < 0) return near;
    const deep = deepestContainer3(p, hit, near.node);
    if (deep.node >= 0) near = deep;
    const closest = closestDeepChild(p, hit, near.node + 1, end[near.node]!);
    return closest.node >= 0
      ? { node: closest.node, distance: near.distance }
      : near;
  };
  return { left: narrow(left), right: narrow(right) };
}

// __synctex_closest_deep_child_v2, over the children of a box, or the top
// level nodes of the page, which run from start to end.
function closestDeepChild(p: Page, hit: Hit, start: number, end: number): Near {
  const ends = p.end;
  let best: Near = NONE;
  for (let child = start; child < end; child = ends[child]!) {
    const near: Near = isBox(p.kind[child]!)
      ? closestDeepChild(p, hit, child + 1, ends[child]!)
      : { node: child, distance: pointDistance(p, hit, child) };
    if (
      near.distance < best.distance ||
      (near.distance === best.distance &&
        (near.node < 0 || p.kind[near.node] !== Kind.Kern))
    )
      best = near;
  }
  return best;
}

function inBox(p: Page, hit: Hit, node: number) {
  return hDistance(p, hit, node) === 0 && vDistance(p, hit, node) === 0;
}

// _synctex_point_h_ordered_distance_v2: positive when the node is to the
// right of the point.
function hDistance(p: Page, hit: Hit, i: number) {
  switch (p.kind[i]) {
    case Kind.VBox:
    case Kind.VoidVBox:
    case Kind.VoidHBox:
    case Kind.HBox: {
      const min = p.h[i]!;
      const max = min + Math.abs(p.width[i]!);
      return hit.h < min ? min - hit.h : hit.h > max ? max - hit.h : 0;
    }
    case Kind.Kern: {
      // A kern's position is recorded after the move. Measure from its
      // closest edge, with a penalty so overlapping nodes win.
      let min: number;
      let max = p.width[i]!;
      if (max < 0) {
        min = p.h[i]!;
        max = min - max;
      } else {
        min = p.h[i]! - max;
        max = p.h[i]!;
      }
      const middle = Math.trunc((min + max) / 2);
      if (hit.h < min) return min - hit.h + 1;
      if (hit.h > max) return max - hit.h - 1;
      if (hit.h > middle) return max - hit.h + 1;
      return min - hit.h - 1;
    }
    case Kind.Rule:
    case Kind.Glue:
    case Kind.Math:
    case Kind.Boundary:
    case Kind.BoxBoundary:
      return p.h[i]! - hit.h;
  }
  return INT_MAX;
}

// _synctex_point_v_ordered_distance_v2: positive when the node is above
// the point.
function vDistance(p: Page, hit: Hit, i: number) {
  let min: number;
  let max: number;
  switch (p.kind[i]) {
    case Kind.VBox:
    case Kind.VoidVBox:
    case Kind.VoidHBox:
    case Kind.HBox:
      min = p.v[i]! - Math.abs(p.height[i]!);
      max = p.v[i]! + Math.abs(p.depth[i]!);
      break;
    case Kind.Rule:
    case Kind.Kern:
    case Kind.Glue:
    case Kind.Math: {
      const parent = p.parent[i]!;
      min = p.v[i]! - Math.abs(p.boxHeight[parent]!);
      max = p.v[i]! + Math.abs(p.boxDepth[parent]!);
      break;
    }
    default:
      return INT_MAX;
  }
  return hit.v < min ? min - hit.v : hit.v > max ? max - hit.v : 0;
}

// _synctex_point_node_distance_v2
function pointDistance(p: Page, hit: Hit, i: number) {
  const h = p.h[i]!;
  const v = p.v[i]!;
  switch (p.kind[i]) {
    case Kind.VBox:
    case Kind.HBox:
      return toBox(
        hit,
        h,
        h + Math.abs(p.width[i]!),
        v - Math.abs(p.height[i]!),
        v + Math.abs(p.depth[i]!),
      );
    case Kind.VoidVBox:
    case Kind.VoidHBox: {
      const top = v - Math.abs(p.height[i]!);
      const bottom = v + Math.abs(p.depth[i]!);
      const right = h + Math.abs(p.width[i]!);
      return Math.min(
        toBox(hit, h, h, top, bottom),
        toBox(hit, right, right, top, bottom),
      );
    }
    case Kind.Kern: {
      const top = v - Math.abs(p.boxHeight[p.parent[i]!]!);
      const other = h - p.width[i]!;
      return Math.min(
        toBox(hit, h, h, top, v),
        toBox(hit, other, other, top, v),
      );
    }
    case Kind.Glue:
    case Kind.Math:
    case Kind.Boundary:
    case Kind.BoxBoundary: {
      const parent = p.parent[i]!;
      const top = v - (parent < 0 ? 0 : Math.abs(p.boxHeight[parent]!));
      return toBox(hit, h, h, top, v);
    }
  }
  return INT_MAX;
}

// _synctex_distance_to_box_v2: a taxicab distance to the box's edges.
function toBox(
  hit: Hit,
  left: number,
  right: number,
  top: number,
  bottom: number,
) {
  const dh = hit.h < left ? left - hit.h : hit.h > right ? hit.h - right : 0;
  const dv = hit.v < top ? top - hit.v : hit.v > bottom ? hit.v - bottom : 0;
  return dh + dv;
}
