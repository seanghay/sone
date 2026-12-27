/**
 * Write THIRD_PARTY_LICENSES.txt: the licences of everything that is compiled
 * into the engine, which go into every npm package.
 *
 *   node scripts/licenses.mjs          writes the file
 *   node scripts/licenses.mjs --check  fails if it is out of date
 *
 * Skia's libraries are in the source that `skia-bindings` downloads when it is
 * built, so writing needs a build before it. Checking does not: it only compares
 * their version. Rust crates come with a licence of their own, and what has none
 * is in `scripts/licenses`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "THIRD_PARTY_LICENSES.txt");

const cargo = (...args) =>
  execFileSync("cargo", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 2 ** 28,
    stdio: ["ignore", "pipe", "inherit"],
  });
const read = (...path) =>
  readFileSync(join(...path), "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
const own = (name) => read(root, "scripts/licenses", `${name}.txt`);

const packages = JSON.parse(
  cargo("metadata", "--format-version", "1", "--locked"),
).packages.map((item) => ({ ...item, folder: dirname(item.manifest_path) }));

/** The crates linked into the engine on these platforms. */
function linked(targets, ...options) {
  const list = cargo(
    ...["tree", "--locked", "--package", "sone", "--prefix", "none"],
    ...["--edges", "normal,no-proc-macro", "--format", "{p}", ...options],
    ...targets.flatMap((target) => ["--target", target]),
  );
  return list.split("\n").flatMap((line) => {
    const [, name, version] = /^(\S+) v(\S+)/.exec(line) ?? [];
    return name == null || name === "sone" ? [] : [`${name} ${version}`];
  });
}

const crates = new Set([
  ...linked([
    "aarch64-apple-darwin",
    "x86_64-apple-darwin",
    "x86_64-pc-windows-msvc",
    "x86_64-unknown-linux-gnu",
    "aarch64-unknown-linux-gnu",
  ]),
  ...linked(["wasm32-unknown-emscripten"], "--features", "wasm"),
]);

/** Crates that are published without the text of their licence. */
const MISSING = {
  napi: "napi",
  "napi-sys": "napi",
  shiki: "shiki",
  "skia-bindings": "rust-skia",
  "skia-safe": "rust-skia",
  taffy: "taffy",
};

function licenseOf(crate) {
  if (MISSING[crate.name]) return own(MISSING[crate.name]);
  const files = readdirSync(crate.folder).filter((file) =>
    /^(licen[cs]e|copying)/i.test(file),
  );
  // Most have a choice of licences, of which MIT is the shortest.
  const file = files.find((file) => /mit/i.test(file)) ?? files.sort()[0];
  if (file == null) {
    throw new Error(
      `${crate.name} ${crate.version} (${crate.license}) has no licence text. Add it to scripts/licenses, and to MISSING in scripts/licenses.mjs.`,
    );
  }
  return read(crate.folder, file);
}

const crate = (name) => packages.find((item) => item.name === name);
const bindings = crate("skia-bindings");
const skia = join(bindings.folder, "skia");
const external = (...path) => read(skia, "third_party/externals", ...path);
const line = "=".repeat(80);

const isCheck = process.argv.includes("--check");
const current = existsSync(output)
  ? readFileSync(output, "utf8").replace(/\r\n/g, "\n")
  : "";
const version = `Skia and its libraries are those of skia-bindings ${bindings.version}.`;

/** The licences of Skia and its libraries. */
function skiaSections() {
  if (existsSync(join(skia, "LICENSE"))) return readSkia();
  if (!isCheck) {
    throw new Error("Build the engine first, which downloads Skia's source.");
  }
  if (!current.includes(version)) return [];
  const all = current.split(`${line}\n`).slice(1);
  const last = all.findIndex((part) => part.startsWith("zlib\n"));
  return Array.from({ length: last / 2 + 1 }, (_, i) => [
    ...all[i * 2].trimEnd().split("\n"),
    all[i * 2 + 1].replace(/^\n+|\n+$/g, ""),
  ]);
}

const readSkia = () => [
  ["Skia", "https://skia.org", read(skia, "LICENSE")],
  ["skcms", "https://skia.org", read(skia, "modules/skcms/LICENSE")],
  ["Brotli", "https://github.com/google/brotli", external("brotli/LICENSE")],
  ["Expat", "https://libexpat.github.io", external("expat/expat/COPYING")],
  ["FreeType", "https://freetype.org", external("freetype/docs/FTL.TXT")],
  ["HarfBuzz", "https://harfbuzz.github.io", external("harfbuzz/COPYING")],
  ["ICU", "https://icu.unicode.org", external("icu/LICENSE")],
  [
    "libjpeg-turbo",
    "https://libjpeg-turbo.org",
    external("libjpeg-turbo/LICENSE.md"),
  ],
  ["libpng", "http://www.libpng.org", external("libpng/LICENSE")],
  [
    "libwebp",
    "https://developers.google.com/speed/webp",
    `${external("libwebp/COPYING")}\n\n${external("libwebp/PATENTS")}`,
  ],
  ["Wuffs", "https://github.com/google/wuffs", external("wuffs/LICENSE-MIT")],
  ["zlib", "https://zlib.net", external("zlib/LICENSE")],
];

const sections = [
  ...skiaSections(),
  [
    "Oniguruma (not in WebAssembly)",
    "https://github.com/kkos/oniguruma",
    read(crate("onig_sys").folder, "oniguruma/COPYING"),
  ],
  ["The Rust standard library", "https://www.rust-lang.org", own("rust")],
  [
    "Emscripten (only in WebAssembly)",
    "https://emscripten.org",
    own("emscripten"),
  ],
  ["musl (only in WebAssembly)", "https://musl.libc.org", own("musl")],
  [
    "libc++, libc++abi, libunwind and compiler-rt (only in WebAssembly)",
    "https://llvm.org",
    own("llvm"),
  ],
];

// Crates with the same text share a section.
const groups = new Map();
for (const item of packages) {
  const name = `${item.name} ${item.version}`;
  if (!crates.has(name)) continue;
  const text = licenseOf(item);
  const key = text.replace(/\s+/g, " ").toLowerCase();
  const group = groups.get(key) ?? { names: [], text, links: new Set() };
  group.names.push(name);
  if (item.repository) {
    group.links.add(item.repository.replace(/(\.git)?\/?$/, ""));
  }
  groups.set(key, group);
}
const byName = [...groups.values()].sort((a, b) =>
  a.names[0].localeCompare(b.names[0], "en"),
);
for (const { names, links, text } of byName) {
  const title = `Rust ${names.length > 1 ? "crates" : "crate"} ${names.join(", ")}`;
  sections.push([title, [...links].join("\n"), text]);
}

const document = `Sone is licensed under the Apache License 2.0, in the file LICENSE. Its engine, the
files sone.node and sone.wasm, also contains the software below, under the
licences that follow.

Portions of this software are copyright (c) The FreeType Project
(https://freetype.org). All rights reserved.

This software is based in part on the work of the Independent JPEG Group.

${version}

${sections.map(([title, link, text]) => `${line}\n${title}\n${link}\n${line}\n\n${text}\n`).join("\n")}`;

if (isCheck) {
  if (current !== document) {
    console.error(
      "THIRD_PARTY_LICENSES.txt is out of date. Run: node scripts/licenses.mjs",
    );
    process.exit(1);
  }
  console.log("THIRD_PARTY_LICENSES.txt is up to date.");
} else {
  writeFileSync(output, document);
  console.log(`Wrote ${output}: ${sections.length} licences`);
}
