/** Draws examples while the site is built. */
import * as sone from "sone";
import * as qrcode from "sone/qrcode";
import { fontFiles } from "./fonts.ts";
import { run } from "./run.ts";

const root = process.cwd();

let ready: Promise<unknown> | undefined;
async function loadFonts() {
  // One after another: the first is the one that texts without a font get.
  for (const [name, file] of Object.entries(fontFiles))
    await sone.Font.load(name, `${root}/node_modules/${file}`);
}

const modules = {
  // Images are URLs of this site, as in the browser.
  sone: {
    ...sone,
    Photo: (src: string | Uint8Array) =>
      sone.Photo(
        typeof src === "string" && src.startsWith("/")
          ? `${root}/public${src}`
          : src,
      ),
  },
  "sone/qrcode": qrcode,
};

export interface Drawn {
  bytes: Uint8Array;
  width: number;
  height: number;
}
const drawn = new Map<string, Promise<Drawn[]>>();

/** The pages of an example as images, or the one image if it has no pages. */
export function draw(code: string): Promise<Drawn[]> {
  let result = drawn.get(code);
  if (!result) {
    result = (async () => {
      ready ??= loadFonts();
      await ready;
      const { default: node, options } = await run(code, modules);
      const output = sone.sone(node, options);
      const canvases = options?.page
        ? await output.pages()
        : [await output.canvas()];
      return Promise.all(
        canvases.map(async (canvas) => ({
          bytes: await canvas.toBufferAsync("webp", {
            density: 2,
            quality: 0.92,
          }),
          width: canvas.width,
          height: canvas.height,
        })),
      );
    })();
    drawn.set(code, result);
  }
  return result;
}
