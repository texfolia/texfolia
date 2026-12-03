// Integer columns for the node table: chunked while parsing, so growing never
// copies, then packed into exact-size typed arrays.

const SHIFT = 14;
const SIZE = 1 << SHIFT;
/** A value's position in its chunk is its index & MASK. */
export const MASK = SIZE - 1;

type IntArray = Uint8Array | Uint16Array | Int32Array | Uint32Array;
type IntArrayType = new (length: number) => IntArray;

/**
 * A growable column of integers in fixed-size chunks. Growing adds a chunk
 * and copies nothing, so a parse leaves no outgrown arrays behind.
 */
export class Chunked {
  length = 0;
  #chunks: IntArray[] = [];
  readonly #type: IntArrayType;

  constructor(type: IntArrayType) {
    this.#type = type;
  }

  push(value: number) {
    const i = this.length++;
    if ((i & MASK) === 0) this.#chunks.push(new this.#type(SIZE));
    this.#chunks[i >>> SHIFT]![i & MASK] = value;
  }
  /**
   * Adds a chunk and returns it, for callers that fill several columns in
   * step and set `length` themselves.
   */
  grow() {
    const chunk = new this.#type(SIZE);
    this.#chunks.push(chunk);
    return chunk;
  }
  /** Frees the chunks that only hold values before index i. */
  dropBefore(i: number) {
    for (let c = (i >>> SHIFT) - 1; c >= 0 && this.#chunks[c]; c--)
      this.#chunks[c] = undefined as never;
  }
  get(i: number) {
    return this.#chunks[i >>> SHIFT]![i & MASK]!;
  }
  set(i: number, value: number) {
    this.#chunks[i >>> SHIFT]![i & MASK] = value;
  }

  /** Copies the values into one array of `type`, dropping the chunks. */
  pack<T extends IntArray>(type: new (length: number) => T): T {
    const out = new type(this.length);
    this.forEach((chunk, offset) => out.set(chunk, offset));
    return out;
  }

  /**
   * Hands out the values a chunk at a time, in order, dropping each chunk
   * once it has been handed out.
   */
  forEach(visit: (chunk: IntArray, offset: number) => void) {
    const chunks = this.#chunks;
    this.#chunks = [];
    for (let c = 0; c < chunks.length; c++) {
      const offset = c * SIZE;
      visit(
        chunks[c]!.subarray(0, Math.min(SIZE, this.length - offset)),
        offset,
      );
      chunks[c] = undefined as never;
    }
    this.length = 0;
  }
}

// The number of set bits in a 32-bit integer. Stays in int32 arithmetic,
// which engines keep fast.
function popcount(x: number) {
  x = (x - ((x >>> 1) & 0x55555555)) | 0;
  x = ((x & 0x33333333) + ((x >>> 2) & 0x33333333)) | 0;
  x = ((x + (x >>> 4)) & 0x0f0f0f0f) | 0;
  return Math.imul(x, 0x01010101) >>> 24;
}

/**
 * One bit per node, with a count of the set bits before every 32: `before(i)`
 * counts the set bits before bit i in constant time. Columns that only some
 * nodes need, or that repeat from node to node, keep one value per set bit.
 */
export class Bits {
  /** The bits, 32 to a word. Signed, so that every value is an int32. */
  readonly words: Int32Array;
  readonly #counts: Int32Array;

  constructor(words: Int32Array, counts: Int32Array) {
    this.words = words;
    this.#counts = counts;
  }

  has(i: number) {
    return ((this.words[i >>> 5]! >>> (i & 31)) & 1) === 1;
  }
  /** The number of set bits before bit i. */
  before(i: number) {
    const word = i >>> 5;
    return (
      this.#counts[word]! + popcount(this.words[word]! & ((1 << (i & 31)) - 1))
    );
  }
  /** The number of set bits up to and including bit i, less one. */
  last(i: number) {
    const word = i >>> 5;
    return (
      this.#counts[word]! +
      popcount(this.words[word]! & ((-1 >>> (31 - (i & 31))) | 0)) -
      1
    );
  }
}

/** Builds `Bits` one bit at a time. */
export class BitsBuilder {
  length = 0;
  total = 0;
  #word = 0;
  readonly #words = new Chunked(Int32Array);
  readonly #counts = new Chunked(Int32Array);

  push(set: boolean) {
    const bit = this.length++ & 31;
    if (bit === 0) this.#counts.push(this.total);
    if (set) {
      this.#word |= 1 << bit;
      this.total++;
    }
    if (bit === 31) {
      this.#words.push(this.#word);
      this.#word = 0;
    }
  }

  pack() {
    if (this.length & 31) {
      this.#words.push(this.#word);
      this.#word = 0;
    }
    return new Bits(
      this.#words.pack(Int32Array),
      this.#counts.pack(Int32Array),
    );
  }
}
