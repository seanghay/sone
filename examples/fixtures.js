/**
 * The fonts and images of the examples. They are those of the tests, so that
 * the repository has them once. In your own project, use your own paths.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const path = (name) => fileURLToPath(new URL(name, import.meta.url));

export const fonts = {
  "Google Sans": path(
    "../test/fixtures/fonts/GoogleSans-VariableFont_GRAD,opsz,wght.ttf",
  ),
  Khmer: path("../test/fixtures/fonts/NotoSansKhmer.ttf"),
  Moul: path("../test/fixtures/fonts/Moul-Regular.ttf"),
};

export const logo = path("../test/fixtures/images/sone.svg");
export const kouprey = path("../test/fixtures/images/kouprey.jpg");

/** Write to `examples/output`. */
export async function save(name, bytes) {
  await mkdir(path("output"), { recursive: true });
  await writeFile(path(`output/${name}`), bytes);
  console.log(`examples/output/${name}`);
}
