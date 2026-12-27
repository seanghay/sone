/**
 * Draws the picture at the top of the README from the examples, at one scale:
 *
 *     npm run build && npm run test:docs && node scripts/cover.mjs
 *
 * The space between the pages is transparent, for light and dark themes.
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Column, Photo, Row, sone } from "sone";

const output = (name) =>
  fileURLToPath(new URL(`../examples/output/${name}`, import.meta.url));

const HEIGHT = 1123;
const GAP = 36;
// As wide as makes the two landscape pages together as high as the others.
const WIDTH = (HEIGHT - GAP) / (794 / 1123 + 630 / 1200);

const page = (name, width, height) =>
  Column(
    Photo(output(name)).size(width, height),
    // White pages need an edge on a white background.
    Column()
      .position("absolute")
      .inset(0)
      .borderWidth(2)
      .borderColor("rgb(128 128 128 / 28%)"),
  ).size(width, height);

const cover = Row(
  page("invoice.png", 794, HEIGHT),
  page("report-1.png", 794, HEIGHT),
  Column(
    page("certificate-1.png", WIDTH, (WIDTH * 794) / 1123),
    page("social-image.jpg", WIDTH, (WIDTH * 630) / 1200),
  ).gap(GAP),
).gap(GAP);

await writeFile(output("cover.webp"), await sone(cover).webp({ quality: 0.9 }));
