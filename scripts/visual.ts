/** Redraw every scene in `test/visual/`. */
import { readdir } from "node:fs/promises";

const directory = new URL("../test/visual/", import.meta.url);

// The first registered font is the one generic names such as `sans-serif` use.
// Some scenes register their own, so the shared fonts have to come first, and
// scenes run one at a time to make the output the same on every run.
await import(new URL("load-test-fonts.ts", directory).href);

const files = await readdir(directory);
for (const file of files.filter((name) => name.endsWith(".ts")).sort()) {
  console.log(file);
  await import(new URL(file, directory).href);
}
