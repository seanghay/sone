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
