/**
 * Drawing by hand: what `SoneCanvas.getCanvas()` returns and `getSkia()` offers.
 *
 * The names and signatures are those of CanvasKit, limited to paints, paths,
 * gradients, filters and images. Paints and paths are plain data, and a canvas
 * is a command stream that crosses into Rust once, when it is finished. Sone's
 * own documents do not go through here.
 */
import type {
  NativeEngine,
  NativeImage,
  NativePicture,
} from "../engine/types.ts";
import { Op, Stream, Verb } from "./stream.ts";

type Rect = Float32Array;
type Color = ArrayLike<number>;

const BLEND_MODES = [
  "Clear",
  "Src",
  "Dst",
  "SrcOver",
  "DstOver",
  "SrcIn",
  "DstIn",
  "SrcOut",
  "DstOut",
  "SrcATop",
  "DstATop",
  "Xor",
  "Plus",
  "Modulate",
  "Screen",
  "Overlay",
  "Darken",
  "Lighten",
  "ColorDodge",
  "ColorBurn",
  "HardLight",
  "SoftLight",
  "Difference",
  "Exclusion",
  "Multiply",
  "Hue",
  "Saturation",
  "Color",
  "Luminosity",
] as const;

/** An immutable value already encoded for the command stream. */
class Encoded {
  readonly data: number[];
  constructor(data: number[]) {
    this.data = data;
  }
  delete(): void {}
}

const NONE = [0];
const encoded = (value: Encoded | null | undefined) => value?.data ?? NONE;

class Paint {
  private style = 0;
  private antiAlias = 0;
  private color: number[] = [0, 0, 0, 1];
  private strokeWidth = 0;
  private miter = 4;
  private cap = 0;
  private join = 0;
  private blend = 3;
  private shader: Encoded | null = null;
  private imageFilter: Encoded | null = null;
  private pathEffect: Encoded | null = null;

  setStyle(style: number) {
    this.style = style;
  }
  setAntiAlias(on: boolean) {
    this.antiAlias = on ? 1 : 0;
  }
  setColor(color: Color) {
    this.color = [color[0], color[1], color[2], color[3]];
  }
  setAlphaf(alpha: number) {
    this.color[3] = alpha;
  }
  setStrokeWidth(width: number) {
    this.strokeWidth = width;
  }
  setStrokeMiter(limit: number) {
    this.miter = limit;
  }
  setStrokeCap(cap: number) {
    this.cap = cap;
  }
  setStrokeJoin(join: number) {
    this.join = join;
  }
  setBlendMode(mode: number) {
    this.blend = mode;
  }
  setShader(shader: Encoded | null) {
    this.shader = shader;
  }
  setImageFilter(filter: Encoded | null) {
    this.imageFilter = filter;
  }
  setPathEffect(effect: Encoded | null) {
    this.pathEffect = effect;
  }
  setMaskFilter(filter: null) {
    unsupported(filter, "mask filters");
  }
  setColorFilter(filter: null) {
    unsupported(filter, "paint color filters");
  }

  write(out: Stream): void {
    const c = this.color;
    out.push(
      this.style,
      this.antiAlias,
      c[0],
      c[1],
      c[2],
      c[3],
      this.strokeWidth,
      this.miter,
      this.cap,
      this.join,
      this.blend,
    );
    out.append(encoded(this.shader));
    out.append(encoded(this.imageFilter));
    out.append(encoded(this.pathEffect));
  }

  delete(): void {}
}

function unsupported(value: unknown, what: string): void {
  if (value != null) {
    throw new Error(`Sone does not support ${what}.`);
  }
}

class Path {
  readonly verbs: ArrayLike<number>;
  private fill = 0;

  constructor(verbs: ArrayLike<number>) {
    this.verbs = verbs;
  }
  setFillType(fill: number) {
    this.fill = fill;
  }
  copy(): Path {
    const path = new Path(this.verbs);
    path.fill = this.fill;
    return path;
  }
  write(out: Stream): void {
    out.push(this.fill, this.verbs.length).append(this.verbs);
  }
  delete(): void {}
}

class PathBuilder {
  private verbs: number[] = [];

  moveTo(x: number, y: number) {
    this.verbs.push(Verb.Move, x, y);
    return this;
  }
  lineTo(x: number, y: number) {
    this.verbs.push(Verb.Line, x, y);
    return this;
  }
  quadTo(cx: number, cy: number, x: number, y: number) {
    this.verbs.push(Verb.Quad, cx, cy, x, y);
    return this;
  }
  cubicTo(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    x: number,
    y: number,
  ) {
    this.verbs.push(Verb.Cubic, ax, ay, bx, by, x, y);
    return this;
  }
  addRect(rect: Rect) {
    this.verbs.push(Verb.Rect, rect[0], rect[1], rect[2], rect[3]);
    return this;
  }
  addPath(path: Path) {
    for (let i = 0; i < path.verbs.length; i++) this.verbs.push(path.verbs[i]);
    return this;
  }
  close() {
    this.verbs.push(Verb.Close);
    return this;
  }
  snapshot(): Path {
    return new Path(this.verbs.slice());
  }
  delete(): void {}
}

class SkiaImage {
  readonly native: NativeImage;
  constructor(native: NativeImage) {
    this.native = native;
  }
  width() {
    return this.native.width;
  }
  height() {
    return this.native.height;
  }
  delete() {
    this.native.dispose();
  }
}

class Picture {
  readonly native: NativePicture;
  constructor(native: NativePicture) {
    this.native = native;
  }
  delete() {
    this.native.dispose();
  }
}

class Canvas {
  private readonly out = new Stream();
  private depth = 1;
  private readonly images: NativeImage[] = [];
  private readonly pictures: NativePicture[] = [];

  save(): number {
    this.out.push(Op.Save);
    return this.depth++;
  }
  saveLayer(paint: Paint = new Paint()): number {
    this.out.push(Op.SaveLayer);
    paint.write(this.out);
    return this.depth++;
  }
  restore() {
    if (this.depth > 1) this.depth--;
    this.out.push(Op.Restore);
  }
  restoreToCount(count: number) {
    this.depth = Math.max(1, Math.min(this.depth, count));
    this.out.push(Op.RestoreToCount, count);
  }
  getSaveCount(): number {
    return this.depth;
  }
  translate(x: number, y: number) {
    this.out.push(Op.Translate, x, y);
  }
  scale(x: number, y: number) {
    this.out.push(Op.Scale, x, y);
  }
  rotate(degrees: number, x: number, y: number) {
    this.out.push(Op.Rotate, degrees, x, y);
  }
  clear(color: Color) {
    this.out.push(Op.Clear, color[0], color[1], color[2], color[3]);
  }
  clipRect(rect: Rect, _op: number, antiAlias: boolean) {
    this.out
      .push(Op.ClipRect)
      .append(rect)
      .push(antiAlias ? 1 : 0);
  }
  clipPath(path: Path, _op: number, antiAlias: boolean) {
    this.out.push(Op.ClipPath);
    path.write(this.out);
    this.out.push(antiAlias ? 1 : 0);
  }
  drawRect(rect: Rect, paint: Paint) {
    this.out.push(Op.DrawRect).append(rect);
    paint.write(this.out);
  }
  drawPath(path: Path, paint: Paint) {
    this.out.push(Op.DrawPath);
    path.write(this.out);
    paint.write(this.out);
  }
  drawLine(x0: number, y0: number, x1: number, y1: number, paint: Paint) {
    this.out.push(Op.DrawLine, x0, y0, x1, y1);
    paint.write(this.out);
  }
  drawImageRect(
    image: { native: NativeImage },
    src: Rect,
    dst: Rect,
    paint: Paint,
  ) {
    this.out
      .push(Op.DrawImageRect, this.images.push(image.native) - 1)
      .append(src)
      .append(dst);
    paint.write(this.out);
  }
  drawPicture(picture: { native: NativePicture }) {
    this.out.push(Op.DrawPicture, this.pictures.push(picture.native) - 1);
  }

  finish(engine: NativeEngine, bounds: Rect): Picture {
    return new Picture(
      engine.record(this.out.view(), bounds, this.images, this.pictures),
    );
  }
}

class PictureRecorder {
  private readonly engine: NativeEngine;
  private bounds: Rect = new Float32Array(4);
  private canvas: Canvas | null = null;

  constructor(engine: NativeEngine) {
    this.engine = engine;
  }
  beginRecording(bounds: Rect): Canvas {
    this.bounds = bounds;
    this.canvas = new Canvas();
    return this.canvas;
  }
  finishRecordingAsPicture(): Picture {
    if (this.canvas == null) throw new Error("Nothing was recorded.");
    const picture = this.canvas.finish(this.engine, this.bounds);
    this.canvas = null;
    return picture;
  }
  delete() {
    this.canvas = null;
  }
}

/** Build the namespace around a loaded engine. */
export function createKit(engine: NativeEngine) {
  const ltrb = (l: number, t: number, r: number, b: number) =>
    new Float32Array([l, t, r, b]);

  return {
    Paint,
    Path: {
      MakeFromSVGString(source: string): Path | null {
        const verbs = engine.parseSvgPath(source);
        return verbs == null ? null : new Path(verbs);
      },
    },
    PathBuilder,
    PictureRecorder: PictureRecorder.bind(
      null,
      engine,
    ) as unknown as new () => PictureRecorder,

    MakeImageFromEncoded(bytes: Uint8Array): SkiaImage | null {
      const image = engine.decodeImage(bytes);
      return image == null ? null : new SkiaImage(image);
    },

    Shader: {
      MakeLinearGradient(
        start: number[],
        end: number[],
        colors: Color[],
        stops: number[],
        mode: number,
      ) {
        const data = [1, ...start, ...end, mode, colors.length];
        for (const c of colors) data.push(c[0], c[1], c[2], c[3]);
        data.push(...stops);
        return new Encoded(data);
      },
    },
    PathEffect: {
      MakeDash: (intervals: number[], phase: number) =>
        new Encoded([intervals.length, ...intervals, phase]),
    },
    ColorFilter: {
      MakeMatrix: (matrix: ArrayLike<number>) =>
        new Encoded(Array.from(matrix)),
    },
    ImageFilter: {
      MakeBlur: (
        sigmaX: number,
        sigmaY: number,
        mode: number,
        input: Encoded | null,
      ) => new Encoded([1, sigmaX, sigmaY, mode, ...encoded(input)]),
      MakeDropShadow: (
        dx: number,
        dy: number,
        sigmaX: number,
        sigmaY: number,
        color: Color,
        input: Encoded | null,
      ) =>
        new Encoded([
          2,
          dx,
          dy,
          sigmaX,
          sigmaY,
          ...Array.from(color),
          ...encoded(input),
        ]),
      MakeDropShadowOnly: (
        dx: number,
        dy: number,
        sigmaX: number,
        sigmaY: number,
        color: Color,
        input: Encoded | null,
      ) =>
        new Encoded([
          3,
          dx,
          dy,
          sigmaX,
          sigmaY,
          ...Array.from(color),
          ...encoded(input),
        ]),
      MakeColorFilter: (filter: Encoded, input: Encoded | null) =>
        new Encoded([4, ...filter.data, ...encoded(input)]),
      MakeCompose: (outer: Encoded | null, inner: Encoded | null) =>
        new Encoded([5, ...encoded(outer), ...encoded(inner)]),
    },

    LTRBRect: ltrb,
    XYWHRect: (x: number, y: number, width: number, height: number) =>
      ltrb(x, y, x + width, y + height),
    Color: (r: number, g: number, b: number, a = 1) =>
      new Float32Array([r / 255, g / 255, b / 255, a]),
    TRANSPARENT: new Float32Array(4),
    BLACK: new Float32Array([0, 0, 0, 1]),

    BlendMode: Object.fromEntries(BLEND_MODES.map((name, i) => [name, i])),
    PaintStyle: { Fill: 0, Stroke: 1 },
    StrokeCap: { Butt: 0, Round: 1, Square: 2 },
    StrokeJoin: { Miter: 0, Round: 1, Bevel: 2 },
    TileMode: { Clamp: 0, Repeat: 1, Mirror: 2, Decal: 3 },
    FillType: { Winding: 0, EvenOdd: 1 },
    ClipOp: { Intersect: 1 },
  };
}

/** The drawing namespace: paints, paths, gradients and filters. */
export type SkiaKit = ReturnType<typeof createKit>;
/** The canvas behind a `SoneCanvas`. */
export type SkiaCanvas = Canvas;
export type SkiaPath = Path;
export type SkiaPathBuilder = PathBuilder;
export type { Paint as SkiaPaint, Picture, SkiaImage };
