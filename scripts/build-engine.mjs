/**
 * Build the Rust engine: the Node.js addon, or with the `wasm` argument the
 * WebAssembly module. Both are written to `prebuilt/`.
 *
 * Neither uses prebuilt Skia binaries on every platform, so a first build may
 * compile Skia from source, which takes several minutes.
 *
 * WebAssembly needs an activated Emscripten SDK. Use the version below: the
 * binding generator cannot read the headers of newer ones.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EMSCRIPTEN = "4.0.23";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "prebuilt");
const target = process.env.CARGO_TARGET_DIR ?? join(root, "target");

const env = { ...process.env, CARGO_TARGET_DIR: target };

const cargo = (...args) =>
  execFileSync("cargo", ["build", "--release", ...args], {
    cwd: root,
    env,
    stdio: "inherit",
  });

function buildWasm() {
  const version = execFileSync("emcc", ["--version"], {
    encoding: "utf8",
    shell: process.platform === "win32",
  }).match(/\d+\.\d+\.\d+/)?.[0];
  if (version !== EMSCRIPTEN) {
    throw new Error(`Emscripten ${EMSCRIPTEN} is needed, but found ${version}`);
  }
  const triple = "wasm32-unknown-emscripten";
  env.CARGO_TARGET_WASM32_UNKNOWN_EMSCRIPTEN_LINKER = "em++";
  // SIMD halves the time to rasterize. Browsers have had it since Safari 16.4.
  env.CARGO_TARGET_WASM32_UNKNOWN_EMSCRIPTEN_RUSTFLAGS =
    "-Ctarget-feature=+simd128";
  // The exception flags must match how Rust's standard library for this target
  // unwinds.
  env.EMCC_CFLAGS = "-fwasm-exceptions -sSUPPORT_LONGJMP=wasm -msimd128";
  cargo(
    ...["--target", triple, "--features", "wasm", "--bin", "sone"],
    // A fifth smaller to download, and no slower.
    ...["--config", 'profile.release.package.skia-bindings.opt-level="s"'],
  );
  const built = join(target, triple, "release");
  copyFileSync(join(built, "sone.js"), join(output, "sone.mjs"));
  copyFileSync(join(built, "sone.wasm"), join(output, "sone.wasm"));
  console.log(`Built ${join(output, "sone.wasm")}`);
}

function buildAddon() {
  // Skia's build calls Apple's `libtool`; GNU libtool from Homebrew has the
  // same name and rejects its flags.
  if (process.platform === "darwin") env.PATH = `/usr/bin:${env.PATH}`;
  cargo("--lib");
  const library = {
    darwin: "libsone_engine.dylib",
    win32: "sone_engine.dll",
  }[process.platform];
  const addon = join(output, "sone.node");
  // Replace by rename: overwriting a loaded library in place crashes macOS.
  copyFileSync(
    join(target, "release", library ?? "libsone_engine.so"),
    `${addon}.tmp`,
  );
  if (process.platform !== "win32") {
    const [tool, flag] =
      process.platform === "darwin"
        ? ["/usr/bin/strip", "-x"]
        : ["strip", "--strip-unneeded"];
    execFileSync(tool, [flag, `${addon}.tmp`], { stdio: "inherit" });
  }
  renameSync(`${addon}.tmp`, addon);
  console.log(`Built ${addon}`);
}

if (process.argv[2] === "wasm") buildWasm();
else buildAddon();
