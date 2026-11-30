import { isBox, Kind, type Nodes } from "./nodes.js";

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

const INT_MAX = 2 ** 31 - 1;
const NONE = { node: -1, distance: INT_MAX };
type Hit = { h: number; v: number };
type Near = { node: number; distance: number };

/**
 * The nodes of a SyncTeX file. Query it with `forward` (source to PDF) and
 * `inverse` (PDF to source).
 */
export class SyncTex {
  readonly #data: Data;
  readonly #n: Nodes;
  // Built on the first forward search: indices of nodes from known files,
  // sorted by file, line, then document order, and where each file starts.
  #order: Uint32Array | null = null;
  #fileStarts: Uint32Array | null = null;

  /** @internal Use `parseSyncTex` or `readSyncTex`. */
  constructor(data: Data) {
    this.#data = data;
    this.#n = data.nodes;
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
    const file = this.#data.names.indexOf(path);
    if (file < 0) return [];
    const order = this.#sorted();
    const starts = this.#fileStarts!;
    const lines = this.#n.line;
    const first = starts[file]!;
    const end = starts[file + 1]!;
    if (first === end) return [];
    const lowerBound = (target: number) => {
      let low = first;
      let high = end;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (lines[order[middle]!]! < target) low = middle + 1;
        else high = middle;
      }
      return low;
    };
    // Same sequence as the reference: line, +1, -1, +2, -2, … 100 tries.
    line = Math.min(line, lines[order[end - 1]!]!);
    for (let offset = 0, tries = 0; tries < 100; tries++) {
      const target = line + offset;
      offset = offset > 0 ? -offset : -offset + 1;
      if (target < 1) continue;
      const at = lowerBound(target);
      if (at === end || lines[order[at]!] !== target) continue;
      const matches: number[] = [];
      for (let i = at; i < end && lines[order[i]!] === target; i++)
        matches.push(order[i]!);
      const leaves = matches.filter((node) => !isBox(this.#n.kind[node]!));
      // Each box once, by page, then the box holding most of the line first.
      const counts = new Map<number, number>();
      for (const node of leaves.length ? leaves : matches) {
        const box = this.#visibleBox(node);
        if (box >= 0) counts.set(box, (counts.get(box) ?? 0) + 1);
      }
      return [...counts.keys()]
        .sort(
          (a, b) =>
            this.#pageIndex(a) - this.#pageIndex(b) ||
            counts.get(b)! - counts.get(a)! ||
            a - b,
        )
        .map((box) => this.#box(box, file, target));
    }
    return [];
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
    const at = this.#data.pages.indexOf(page);
    if (at < 0) return null;
    const start = this.#data.pageStarts[at]!;
    const end = this.#data.pageStarts[at + 1]!;
    if (start === end) return null;
    const { unit, offsetX, offsetY } = this.#data;
    const hit = {
      h: Math.trunc((x - offsetX) / unit),
      v: Math.trunc((y - offsetY) / unit),
    };
    const candidates = this.#editQuery(hit, start, end);
    const n = this.#n;
    const found = candidates.find((node) => node >= 0 && n.file[node]! >= 0);
    if (found === undefined) return null;
    const box = this.#visibleBox(found);
    const result = this.#box(box, n.file[found]!, n.line[found]!);
    const dx = Math.max(result.x - x, 0, x - result.x - result.width);
    const dy = Math.max(result.y - y, 0, y - result.y - result.height);
    return Math.hypot(dx, dy) <= maxDistance ? result : null;
  }

  // synctex_iterator_new_edit: the nodes found, best first.
  #editQuery(hit: Hit, start: number, end: number): number[] {
    const n = this.#n;
    let node = -1;
    let left: Near = NONE;
    let right: Near = { node: -1, distance: 0 };
    // Boxes in the order the reference lists them: the last to close first.
    const hboxes: number[] = [];
    for (let i = start; i < end; i++)
      if (n.kind[i] === Kind.HBox) hboxes.push(i);
    hboxes.sort((a, b) => n.end(a) - n.end(b) || b - a).reverse();
    const containing = hboxes.findIndex((box) => this.#inBox(hit, box));
    if (containing >= 0) {
      node = hboxes[containing]!;
      for (const next of hboxes.slice(containing + 1))
        if (this.#inBox(hit, next)) node = this.#smallest(next, node);
      node = this.#deepestContainer(hit, node);
      ({ left, right } = this.#closestChildren(hit, node));
    } else {
      left = this.#closestDeepChild(hit, -1, start, end);
      right = { node: -1, distance: 0 };
    }
    if (right.node >= 0 && left.node >= 0) {
      if (
        n.file[right.node] !== n.file[left.node] ||
        n.line[right.node] !== n.line[left.node]
      ) {
        if (
          n.line[right.node]! < n.line[left.node]! ||
          (n.line[right.node] === n.line[left.node] &&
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

  // _synctex_smallest_container_v2
  #smallest(a: number, b: number) {
    const n = this.#n;
    const height = (i: number) => Math.abs(n.height(i)) + Math.abs(n.depth(i));
    const areaA = height(a) * Math.abs(n.width[a]!);
    const areaB = height(b) * Math.abs(n.width[b]!);
    if (areaA !== areaB) return areaA < areaB ? a : b;
    if (height(a) !== height(b)) return height(a) < height(b) ? a : b;
    return a;
  }

  // _synctex_eq_deepest_container_v2
  #deepestContainer(hit: Hit, node: number): number {
    const n = this.#n;
    if (node < 0 || n.end(node) === node + 1) return -1;
    for (const child of this.#children(node))
      if (this.#inBox(hit, child)) {
        const deep = this.#deepestContainer(hit, child);
        if (deep >= 0) return deep;
      }
    if (n.kind[node] === Kind.VBox) {
      let best: Near = NONE;
      for (const child of this.#children(node))
        if (n.end(child) > child + 1) {
          const distance = this.#distance(hit, child);
          if (distance <= best.distance) best = { node: child, distance };
        }
      if (best.node >= 0) return best.node;
    }
    return this.#inBox(hit, node) ? node : -1;
  }

  // _synctex_eq_deepest_container_v3
  #deepestContainer3(hit: Hit, node: number): Near {
    const n = this.#n;
    if (n.end(node) === node + 1) return NONE;
    for (const child of this.#children(node)) {
      const deep = this.#deepestContainer3(hit, child);
      if (deep.node >= 0) return deep;
    }
    if (n.kind[node] === Kind.VBox) {
      let best: Near = NONE;
      for (const child of this.#children(node))
        if (n.end(child) > child + 1) {
          const distance = this.#distance(hit, child);
          if (distance < best.distance) best = { node: child, distance };
        }
      if (best.node >= 0) return best;
    }
    return this.#inBox(hit, node) ? { node, distance: 0 } : NONE;
  }

  // _synctex_eq_get_closest_children_in_box_v2. The reference's version for
  // vertical boxes never finds anything, so neither does this one.
  #closestChildren(hit: Hit, node: number): { left: Near; right: Near } {
    const n = this.#n;
    let left: Near = NONE;
    let right: Near = NONE;
    if (node < 0 || n.end(node) === node + 1 || n.kind[node] !== Kind.HBox)
      return { left, right };
    const better = (current: Near, child: number) =>
      current.node >= 0 &&
      n.file[current.node] === n.file[child] &&
      n.line[current.node]! > n.line[child]!;
    for (const child of this.#children(node)) {
      const distance = this.#hDistance(hit, child);
      if (distance > 0) {
        if (
          right.distance > distance ||
          (right.distance === distance && better(right, child))
        )
          right = { node: child, distance };
      } else if (distance === 0) {
        if (n.end(child) > child + 1) return this.#closestChildren(hit, child);
        left = { node: child, distance: 0 };
      } else if (
        left.distance > -distance ||
        (left.distance === -distance && better(left, child))
      )
        left = { node: child, distance: -distance };
    }
    const narrow = (near: Near): Near => {
      if (near.node < 0) return near;
      const deep = this.#deepestContainer3(hit, near.node);
      if (deep.node >= 0) near = deep;
      const closest = this.#closestDeepChild(hit, near.node);
      return closest.node >= 0
        ? { node: closest.node, distance: near.distance }
        : near;
    };
    return { left: narrow(left), right: narrow(right) };
  }

  // __synctex_closest_deep_child_v2, over a box's children or, with no box,
  // over the top level nodes between start and end.
  #closestDeepChild(
    hit: Hit,
    node: number,
    start = node + 1,
    end = this.#n.end(node),
  ): Near {
    const n = this.#n;
    let best: Near = NONE;
    for (let child = start; child < end; child = n.end(child)) {
      const near: Near = isBox(n.kind[child]!)
        ? this.#closestDeepChild(hit, child)
        : { node: child, distance: this.#distance(hit, child) };
      if (
        near.distance < best.distance ||
        (near.distance === best.distance &&
          (near.node < 0 || n.kind[near.node] !== Kind.Kern))
      )
        best = near;
    }
    return best;
  }

  *#children(node: number) {
    const n = this.#n;
    for (let child = node + 1; child < n.end(node); child = n.end(child))
      yield child;
  }

  #inBox(hit: Hit, node: number) {
    return this.#hDistance(hit, node) === 0 && this.#vDistance(hit, node) === 0;
  }

  // _synctex_point_h_ordered_distance_v2: positive when the node is to the
  // right of the point.
  #hDistance(hit: Hit, i: number) {
    const n = this.#n;
    switch (n.kind[i]) {
      case Kind.VBox:
      case Kind.VoidVBox:
      case Kind.VoidHBox:
      case Kind.HBox: {
        const min = n.h[i]!;
        const max = min + Math.abs(n.width[i]!);
        return hit.h < min ? min - hit.h : hit.h > max ? max - hit.h : 0;
      }
      case Kind.Kern: {
        // A kern's position is recorded after the move. Measure from its
        // closest edge, with a penalty so overlapping nodes win.
        let min: number;
        let max = n.width[i]!;
        if (max < 0) {
          min = n.h[i]!;
          max = min - max;
        } else {
          min = n.h[i]! - max;
          max = n.h[i]!;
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
        return n.h[i]! - hit.h;
    }
    return INT_MAX;
  }

  // _synctex_point_v_ordered_distance_v2: positive when the node is above
  // the point.
  #vDistance(hit: Hit, i: number) {
    const n = this.#n;
    let min: number;
    let max: number;
    switch (n.kind[i]) {
      case Kind.VBox:
      case Kind.VoidVBox:
      case Kind.VoidHBox:
      case Kind.HBox:
        min = n.v[i]! - Math.abs(n.height(i));
        max = n.v[i]! + Math.abs(n.depth(i));
        break;
      case Kind.Rule:
      case Kind.Kern:
      case Kind.Glue:
      case Kind.Math: {
        const parent = n.parent[i]!;
        min = n.v[i]! - Math.abs(n.boxHeight(parent));
        max = n.v[i]! + Math.abs(n.boxDepth(parent));
        break;
      }
      default:
        return INT_MAX;
    }
    return hit.v < min ? min - hit.v : hit.v > max ? max - hit.v : 0;
  }

  // _synctex_point_node_distance_v2
  #distance(hit: Hit, i: number) {
    const n = this.#n;
    const h = n.h[i]!;
    const v = n.v[i]!;
    switch (n.kind[i]) {
      case Kind.VBox:
      case Kind.HBox:
        return toBox(
          hit,
          h,
          h + Math.abs(n.width[i]!),
          v - Math.abs(n.height(i)),
          v + Math.abs(n.depth(i)),
        );
      case Kind.VoidVBox:
      case Kind.VoidHBox: {
        const top = v - Math.abs(n.height(i));
        const bottom = v + Math.abs(n.depth(i));
        const right = h + Math.abs(n.width[i]!);
        return Math.min(
          toBox(hit, h, h, top, bottom),
          toBox(hit, right, right, top, bottom),
        );
      }
      case Kind.Kern: {
        const top = v - Math.abs(n.boxHeight(n.parent[i]!));
        const other = h - n.width[i]!;
        return Math.min(
          toBox(hit, h, h, top, v),
          toBox(hit, other, other, top, v),
        );
      }
      case Kind.Glue:
      case Kind.Math:
      case Kind.Boundary:
      case Kind.BoxBoundary: {
        const parent = n.parent[i]!;
        const top = v - (parent < 0 ? 0 : Math.abs(n.boxHeight(parent)));
        return toBox(hit, h, h, top, v);
      }
    }
    return INT_MAX;
  }

  // _synctex_node_box_visible: the box to show for a node. From the box
  // around it, climb enclosing horizontal boxes while their mean line stays
  // within one line, stopping at the first that is large.
  #visibleBox(node: number) {
    const n = this.#n;
    if (!isBox(n.kind[node]!)) node = n.parent[node]!;
    if (node < 0) return node;
    const { bound } = this.#data;
    const mean = this.#meanLine(node);
    for (
      let parent = n.parent[node]!;
      parent >= 0;
      parent = n.parent[parent]!
    ) {
      if (n.kind[parent] !== Kind.HBox) continue;
      if (Math.abs(mean - n.mean(parent)) > 1) return node;
      if (
        n.boxWidth(parent) > bound ||
        n.boxHeight(parent) + n.boxDepth(parent) > bound
      )
        return parent;
      node = parent;
    }
    return node;
  }

  #meanLine(node: number) {
    const n = this.#n;
    if (n.kind[node] === Kind.HBox) return n.mean(node);
    const parent = n.parent[node]!;
    return parent >= 0 && n.kind[parent] === Kind.HBox
      ? n.mean(parent)
      : n.line[node]!;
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

  #box(box: number, file: number, line: number): SyncTexBox {
    const n = this.#n;
    const { unit, offsetX, offsetY, names, pages } = this.#data;
    const low = this.#pageIndex(box);
    const width = n.width[box]!;
    const height = Math.abs(n.height(box));
    return {
      path: names[file]!,
      line,
      page: pages[low]!,
      x: (width < 0 ? n.h[box]! + width : n.h[box]!) * unit + offsetX,
      y: (n.v[box]! - height) * unit + offsetY,
      width: Math.abs(width) * unit,
      height: (height + Math.abs(n.depth(box))) * unit,
    };
  }

  #sorted() {
    if (this.#order) return this.#order;
    const n = this.#n;
    const files = this.#data.names.length;
    const starts = new Uint32Array(files + 1);
    for (let i = 0; i < n.count; i++)
      if (this.#searchable(i)) starts[n.file[i]! + 1]!++;
    for (let f = 0; f < files; f++) starts[f + 1]! += starts[f]!;
    const next = starts.slice(0, files);
    const order = new Uint32Array(starts[files]!);
    for (let i = 0; i < n.count; i++)
      if (this.#searchable(i)) order[next[n.file[i]!]!++] = i;
    const lines = n.line;
    for (let f = 0; f < files; f++)
      order
        .subarray(starts[f]!, starts[f + 1]!)
        .sort((a, b) => lines[a]! - lines[b]! || a - b);
    this.#fileStarts = starts;
    this.#order = order;
    return order;
  }

  // The nodes the reference parser lists by line ("friends"): not void boxes
  // or boxes with contents, and a box's leading boundary only while it has
  // the box's line.
  #searchable(i: number) {
    const n = this.#n;
    if (n.file[i]! < 0 || n.hidden[i]) return false;
    switch (n.kind[i]) {
      case Kind.HBox:
      case Kind.VoidHBox:
      case Kind.VoidVBox:
        return false;
      case Kind.VBox:
        return n.end(i) === i + 1;
      case Kind.BoxBoundary:
        return n.parent[i] === i - 1 && n.line[i] === n.line[i - 1];
    }
    return true;
  }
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
