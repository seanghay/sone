/** Sends code to the worker, one at a time, and only the newest of what waits. */
import type { Format, Reply, Request } from "./worker.ts";

export type { Format, Reply };

/** Code that takes longer than this is stopped, such as a loop without an end. */
const LIMIT = 10_000;

interface Job extends Request {
  done: (reply: Reply | undefined) => void;
}
let worker: Worker | undefined;
let isReady = false;
let current: Job | undefined;
let waiting: Job | undefined;
let timer: ReturnType<typeof setTimeout>;
let count = 0;

function finish(reply: Reply | undefined) {
  clearTimeout(timer);
  current?.done(reply);
  current = undefined;
  next();
}
function stop(error: string) {
  worker?.terminate();
  worker = undefined;
  isReady = false;
  finish({ id: 0, warnings: [], error });
}
function watch() {
  clearTimeout(timer);
  // Loading the engine can take longer than this on a slow connection.
  if (current && isReady)
    timer = setTimeout(
      () => stop("This took longer than 10 seconds, so it was stopped."),
      LIMIT,
    );
}

/** Starts loading the engine, which is 3 MB, before it is needed. */
export function prepare() {
  if (worker) return;
  worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  worker.onmessage = ({ data }: MessageEvent<Reply | "ready">) => {
    if (data === "ready") {
      isReady = true;
      watch();
    } else if (data.id === -1 && "error" in data) stop(data.error);
    else if (data.id === current?.id) finish(data);
  };
  worker.onerror = (event) =>
    stop(event.message || "Sone could not be loaded.");
}

function next() {
  if (current || !waiting) return;
  prepare();
  current = waiting;
  waiting = undefined;
  const { id, code, format, density } = current;
  worker?.postMessage({ id, code, format, density } satisfies Request);
  watch();
}

/** Gives nothing if newer code came before this was drawn. */
export function draw(code: string, format: Format = "image") {
  return new Promise<Reply | undefined>((done) => {
    waiting?.done(undefined);
    waiting = {
      id: ++count,
      code,
      format,
      density: devicePixelRatio > 1 ? 2 : 1,
      done,
    };
    next();
  });
}

export function duration(time: number) {
  return time < 10 ? `${time.toFixed(1)} ms` : `${Math.round(time)} ms`;
}

/** Shows pages as images, and frees those that were there. */
export function showPages(
  figure: HTMLElement,
  pages: { bytes: Uint8Array<ArrayBuffer>; width: number; height: number }[],
) {
  const images = pages.map(({ bytes, width, height }, i) => {
    const image = new Image(width, height);
    image.alt = pages.length > 1 ? `Page ${i + 1}` : "What the code draws";
    image.src = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
    return image;
  });
  // Once they can be shown, so that nothing flickers.
  return Promise.all(images.map((image) => image.decode())).then(() => {
    for (const { src } of figure.querySelectorAll("img"))
      if (src.startsWith("blob:")) URL.revokeObjectURL(src);
    figure.classList.toggle("live-pages", images.length > 1);
    figure.replaceChildren(...images);
  });
}
