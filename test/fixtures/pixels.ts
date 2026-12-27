import type { sone } from "../../src/index.ts";

type Rgba = [red: number, green: number, blue: number, alpha: number];

/** Render to pixels, readable by position. */
export async function pixelsOf(
  rendering: ReturnType<typeof sone>,
): Promise<(x: number, y: number) => Rgba> {
  const canvas = await rendering.canvas();
  const pixels = canvas.toBuffer("raw");
  const { width } = canvas;
  canvas.delete();
  return (x, y) => {
    const at = (y * width + x) * 4;
    return Array.from(pixels.subarray(at, at + 4)) as Rgba;
  };
}

export interface Ink {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far what is dark reaches, measured in this many steps per pixel. */
export async function inkOf(
  rendering: ReturnType<typeof sone>,
  density = 8,
): Promise<Ink> {
  const canvas = await rendering.canvas();
  const pixels = canvas.toBuffer("raw", { density });
  const width = Math.round(canvas.width * density);
  canvas.delete();
  const ink = { left: Infinity, top: Infinity, right: 0, bottom: 0 };
  for (let at = 0; at < pixels.length; at += 4) {
    const isDark = pixels[at + 3] > 127 && pixels[at + 1] < 128;
    if (!isDark) continue;
    const [x, y] = [(at / 4) % width, Math.floor(at / 4 / width)];
    ink.left = Math.min(ink.left, x / density);
    ink.top = Math.min(ink.top, y / density);
    ink.right = Math.max(ink.right, (x + 1) / density);
    ink.bottom = Math.max(ink.bottom, (y + 1) / density);
  }
  return ink;
}
