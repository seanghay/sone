/** Checks that every link and image in `dist` leads somewhere. Run it after a build. */
import { existsSync, readdirSync, readFileSync } from "node:fs";

const dist = `${import.meta.dirname}/../dist`;
const files = readdirSync(dist).filter((file) => file.endsWith(".html"));
const read = (file) => readFileSync(`${dist}/${file}`, "utf8");
const ids = new Map(
  files.map((file) => [
    file,
    new Set([...read(file).matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id)),
  ]),
);
const samples = JSON.parse(
  /id="samples">(.*?)<\/script>/s.exec(read("playground.html"))[1],
);

const broken = new Set();
let count = 0;
const check = (link, from) => {
  count++;
  const url = new URL(
    link.replaceAll("&amp;", "&"),
    `http://site/${from === "index.html" ? "" : from.slice(0, -5)}`,
  );
  if (url.host !== "site") return;
  const path = decodeURIComponent(url.pathname.slice(1));
  const id = decodeURIComponent(url.hash.slice(1));
  const page = path === "" ? "index.html" : `${path}.html`;
  if (!ids.has(page)) {
    if (!existsSync(`${dist}/${path}`)) broken.add(`${from}: ${link}`);
  } else if (
    id &&
    !(page === "playground.html" ? id in samples : ids.get(page).has(id))
  ) {
    broken.add(`${from}: ${link}`);
  }
};
for (const file of files) {
  for (const [, link] of read(file).matchAll(/\s(?:href|src)="([^"]*)"/g))
    check(link, file);
}
for (const { href } of JSON.parse(read("search.json")))
  check(href, "search.json");

if (broken.size) {
  console.error(`Links that lead nowhere:\n  ${[...broken].join("\n  ")}`);
  process.exit(1);
}
console.log(`All ${count} links lead somewhere.`);
