/**
 * Encoder for the drawing command stream read by `crates/sone-engine/src/engine/paint/stream.rs`.
 *
 * A whole canvas is recorded into one `Float32Array` and crosses into Rust in a
 * single call. The two files must agree on opcodes and field order.
 */

export const Op = {
  Save: 0,
  Restore: 1,
  RestoreToCount: 2,
  Translate: 3,
  Scale: 4,
  Rotate: 5,
  ClipRect: 6,
  ClipPath: 7,
  SaveLayer: 8,
  DrawRect: 9,
  DrawPath: 10,
  DrawLine: 11,
  DrawImageRect: 12,
  Clear: 14,
  DrawPicture: 15,
} as const;

export const Verb = {
  Move: 0,
  Line: 1,
  Quad: 2,
  Cubic: 3,
  Close: 4,
  Conic: 5,
  Rect: 6,
} as const;

/** A growable `Float32Array`. */
export class Stream {
  private data: Float32Array<ArrayBuffer>;
  private length = 0;

  constructor(capacity = 1024) {
    this.data = new Float32Array(capacity);
  }

  private reserve(count: number): void {
    const needed = this.length + count;
    if (needed <= this.data.length) return;
    const grown = new Float32Array(Math.max(needed, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }

  push(...values: number[]): this {
    this.reserve(values.length);
    for (let i = 0; i < values.length; i++) {
      this.data[this.length++] = values[i];
    }
    return this;
  }

  append(values: ArrayLike<number>): this {
    this.reserve(values.length);
    this.data.set(values, this.length);
    this.length += values.length;
    return this;
  }

  /** A view of what has been written; valid until the next write. */
  view(): Float32Array<ArrayBuffer> {
    return this.data.subarray(0, this.length);
  }
}
