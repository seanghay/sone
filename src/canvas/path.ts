/**
 * Path construction, from an SVG path string or imperatively, for drawing by
 * hand on `SoneCanvas.getCanvas()`.
 *
 * Skia's `Path` is immutable and `PathBuilder` does the construction, so a
 * builder is kept for mutation and snapshotted when a drawable path is needed.
 */

import { kit } from "../engine/load.ts";
import type { SkiaPath, SkiaPathBuilder } from "./kit.ts";

export type FillRule = "nonzero" | "evenodd";

export class SonePath {
  private builder: SkiaPathBuilder | null = null;
  private snapshot: SkiaPath | null = null;

  constructor(source?: string | SonePath) {
    const skia = kit();

    if (typeof source === "string") {
      const parsed = skia.Path.MakeFromSVGString(source);
      if (parsed == null) {
        throw new Error(`Invalid SVG path data: ${JSON.stringify(source)}`);
      }
      this.snapshot = parsed;
    } else if (source instanceof SonePath) {
      this.snapshot = source.path.copy();
    } else {
      this.builder = new skia.PathBuilder();
    }
  }

  /** The drawable Path, snapshotting pending mutations on demand. */
  get path(): SkiaPath {
    if (this.snapshot == null) {
      if (this.builder == null) throw new Error("SonePath has been deleted.");
      this.snapshot = this.builder.snapshot();
    }
    return this.snapshot;
  }

  /**
   * Prepare for mutation. A path created from an SVG string has no builder, so
   * one is seeded from the existing geometry the first time it is edited.
   */
  private edit(): SkiaPathBuilder {
    if (this.builder == null) {
      this.builder = new (kit().PathBuilder)();
      if (this.snapshot != null) this.builder.addPath(this.snapshot);
    }
    // Any pending snapshot is stale once the builder changes.
    if (this.snapshot != null) {
      this.snapshot.delete();
      this.snapshot = null;
    }
    return this.builder;
  }

  moveTo(x: number, y: number): this {
    this.edit().moveTo(x, y);
    return this;
  }

  lineTo(x: number, y: number): this {
    this.edit().lineTo(x, y);
    return this;
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number): this {
    this.edit().quadTo(cx, cy, x, y);
    return this;
  }

  bezierCurveTo(
    c1x: number,
    c1y: number,
    c2x: number,
    c2y: number,
    x: number,
    y: number,
  ): this {
    this.edit().cubicTo(c1x, c1y, c2x, c2y, x, y);
    return this;
  }

  rect(x: number, y: number, width: number, height: number): this {
    this.edit().addRect(kit().XYWHRect(x, y, width, height));
    return this;
  }

  closePath(): this {
    this.edit().close();
    return this;
  }

  addPath(other: SonePath): this {
    this.edit().addPath(other.path);
    return this;
  }

  /**
   * Fill rule is *path state* in Skia but a *fill argument* in Canvas2D.
   *
   * Returning a copy keeps draws that share this path independent.
   */
  withFillType(rule: FillRule): SonePath {
    const skia = kit();
    const copy = new SonePath(this);
    copy.path.setFillType(
      rule === "evenodd" ? skia.FillType.EvenOdd : skia.FillType.Winding,
    );
    return copy;
  }

  delete(): void {
    this.snapshot?.delete();
    this.snapshot = null;
    this.builder?.delete();
    this.builder = null;
  }

  isDeleted(): boolean {
    return this.snapshot == null && this.builder == null;
  }
}
