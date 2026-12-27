/**
 * Prepare the native addons for npm, where each platform's addon is a package
 * of its own and npm installs only the matching one. Used by CI.
 *
 *   node scripts/release.mjs tag <git tag>
 *     prints the npm tag to publish under: `next` for versions such as
 *     2.0.0-beta.1, else `latest`. Fails if the git tag is for another version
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

/** What every package has to come with, as it contains the engine. */
const LICENSES = ["LICENSE", "THIRD_PARTY_LICENSES.txt"];

const [command, file, platform, arch, libc] = process.argv.slice(2);

if (command === "tag") {
  if (file !== `v${sone.version}`) {
    console.error(
      `The git tag is ${file}, but package.json has version ${sone.version}.`,
    );
    process.exit(1);
  }
  console.log(sone.version.includes("-") ? "next" : "latest");
} else if (command === "platform") {
  // Must match `installedAddon()` in src/platform/node.ts.
  const suffix = libc === "glibc" ? "-gnu" : "";
  const name = `sone-${platform}-${arch}${suffix}`;
  if (!PLATFORMS.includes(name)) throw new Error(`Unknown package ${name}`);
  const directory = join(packages, name);
  mkdirSync(directory, { recursive: true });
  copyFileSync(file, join(directory, "sone.node"));
  for (const license of LICENSES) {
    copyFileSync(join(root, license), join(directory, license));
  }
  // Bundlers copy a file named like this, but few can import an addon.
  writeFileSync(
    join(directory, "index.js"),
    'export default new URL("./sone.node", import.meta.url);\n',
  );
  writeFileSync(
    join(directory, "README.md"),
    `# ${name}\n\nThe native engine of [Sone](https://www.npmjs.com/package/sone) for ${platform} ${arch}. npm installs it with \`sone\` where it fits, so there is no need to install it yourself.\n`,
  );
  write(join(directory, "package.json"), {
    name,
    version: sone.version,
    description: `Sone's engine for ${platform} ${arch}`,
    repository: sone.repository,
    license: sone.license,
    type: "module",
    exports: "./index.js",
    engines: sone.engines,
    files: ["index.js", "sone.node", "THIRD_PARTY_LICENSES.txt"],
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
  throw new Error("Expected tag, platform, link or check");
}
