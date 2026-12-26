/**
 * Prepare the native addons for npm, where each platform's addon is a package
 * of its own and npm installs only the matching one. Used by CI.
 *
 *   node scripts/release.mjs platform <file> <platform> <arch> [libc]
 *     writes the package for one addon to `prebuilt/npm/<name>`
 *   node scripts/release.mjs link
 *     makes `sone` depend on every package in `prebuilt/npm`
 *   node scripts/release.mjs check
 *     fails if `sone` is not ready to publish
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = join(root, "package.json");
const prebuilt = join(root, "prebuilt");
const packages = join(prebuilt, "npm");
const sone = JSON.parse(readFileSync(manifest, "utf8"));
const write = (path, value) =>
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Every platform that must be present in a release. */
const PLATFORMS = [
  "sone-darwin-arm64",
  "sone-darwin-x64",
  "sone-linux-arm64-gnu",
  "sone-linux-x64-gnu",
  "sone-win32-x64",
];

const [command, file, platform, arch, libc] = process.argv.slice(2);

if (command === "platform") {
  // Must match `platformPackage()` in src/engine/native.ts.
  const suffix = libc === "glibc" ? "-gnu" : "";
  const name = `sone-${platform}-${arch}${suffix}`;
  if (!PLATFORMS.includes(name)) throw new Error(`Unknown package ${name}`);
  const directory = join(packages, name);
  mkdirSync(directory, { recursive: true });
  copyFileSync(file, join(directory, "sone.node"));
  write(join(directory, "package.json"), {
    name,
    version: sone.version,
    description: `Sone's engine for ${platform} ${arch}`,
    repository: sone.repository,
    license: sone.license,
    main: "sone.node",
    files: ["sone.node"],
    os: [platform],
    cpu: [arch],
    ...(libc && { libc: [libc] }),
  });
  console.log(`Wrote ${directory}`);
} else if (command === "link") {
  const names = existsSync(packages) ? readdirSync(packages).sort() : [];
  sone.optionalDependencies = Object.fromEntries(
    names.map((name) => [name, sone.version]),
  );
  write(manifest, sone);
  console.log(`Linked ${names.join(", ")}`);
} else if (command === "check") {
  const problems = [];
  for (const output of ["sone.mjs", "sone.wasm"]) {
    if (!existsSync(join(prebuilt, output))) {
      problems.push(`prebuilt/${output} is missing (npm run build:wasm)`);
    }
  }
  for (const name of PLATFORMS) {
    if (sone.optionalDependencies?.[name] !== sone.version) {
      problems.push(`${name}@${sone.version} is not linked`);
    }
  }
  if (problems.length > 0) {
    console.error(
      `Not ready to publish; releases are built by CI.\n${problems.join("\n")}`,
    );
    process.exit(1);
  }
} else {
  throw new Error("Expected platform, link or check");
}
