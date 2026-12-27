/** Runs examples in the browser, away from the page, which can stop them. */

import moul from "@fontsource/moul/files/moul-khmer-400-normal.woff2?url";
import latinExtended from "@fontsource-variable/google-sans/files/google-sans-latin-ext-wght-normal.woff2?url";
import latin from "@fontsource-variable/google-sans/files/google-sans-latin-wght-normal.woff2?url";
import khmer from "@fontsource-variable/noto-sans-khmer/files/noto-sans-khmer-khmer-wght-normal.woff2?url";
import * as sone from "sone";
import * as qrcode from "sone/qrcode";
import { run } from "../lib/run.ts";

export type Format = "image" | "pdf" | "svg" | "metadata";
export interface Page {
  bytes: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}
export interface Request {
  id: number;
  code: string;
  format: Format;
  density: number;
}
export type Reply = { id: number; warnings: string[] } & (
  | { time: number; pages: Page[] }
  | { time: number; file: Uint8Array<ArrayBuffer> }
  | { time: number; text: string }
  | { error: string }
);

const fonts = {
  "Google Sans": latin,
  "Google Sans Extended": latinExtended,
  "Noto Sans Khmer": khmer,
  Moul: moul,
};
const load = async () => {
  for (const [name, url] of Object.entries(fonts))
    await sone.Font.load(name, new URL(url, location.href).href);
};
const ready = load();
ready.then(
  () => postMessage("ready"),
  (error) =>
    postMessage({
      id: -1,
      warnings: [],
      error: `Sone could not start: ${error.message}`,
    }),
);

let warnings: string[] = [];
console.warn = (...parts: unknown[]) =>
  warnings.push(parts.join(" ").replace(/^\[sone\] /, ""));

async function draw({ code, format, density }: Request) {
  const { default: node, options } = await run(code, {
    sone,
    "sone/qrcode": qrcode,
  });
  const output = sone.sone(node, options);
  const start = performance.now();
  const taken = () => performance.now() - start;
  if (format === "pdf") {
    const file = (await output.pdf()) as Uint8Array<ArrayBuffer>;
    return { time: taken(), file };
  }
  if (format === "svg") {
    const text = new TextDecoder().decode(await output.svg());
    return { time: taken(), text };
  }
  if (format === "metadata") {
    const { metadata } = await output.canvasWithMetadata();
    return { time: taken(), text: JSON.stringify(metadata, null, 2) };
  }
  const canvases =
    options?.page || options?.pageHeight
      ? await output.pages()
      : [await output.canvas()];
  const pages: Page[] = [];
  for (const canvas of canvases) {
    const bytes = (await canvas.toBufferAsync("png", {
      density,
    })) as Uint8Array<ArrayBuffer>;
    pages.push({ bytes, width: canvas.width, height: canvas.height });
  }
  return { time: taken(), pages };
}

addEventListener("message", async ({ data }: MessageEvent<Request>) => {
  warnings = [];
  let reply: Reply;
  try {
    await ready;
    reply = { id: data.id, warnings, ...(await draw(data)) };
  } catch (error) {
    reply = {
      id: data.id,
      warnings,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  postMessage(reply);
});
