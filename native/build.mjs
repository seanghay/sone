/**
 * Build the Rust engine: the Node.js addon at `native/sone.node`, or with the
 * `wasm` argument the WebAssembly module in `native/wasm/`.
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

const here = dirname(fileURLToPath(import.meta.url));
const target = process.env.CARGO_TARGET_DIR ?? join(here, "target");

const env = { ...process.env, CARGO_TARGET_DIR: target };

const cargo = (...args) =>
  execFileSync("cargo", ["build", "--release", ...args], {
    cwd: here,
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
  copyFileSync(join(built, "sone.js"), join(here, "wasm", "sone.mjs"));
  copyFileSync(join(built, "sone.wasm"), join(here, "wasm", "sone.wasm"));
  console.log(`Built ${join(here, "wasm")}`);
}

function buildAddon() {
  // Skia's build calls Apple's `libtool`; GNU libtool from Homebrew has the
  // same name and rejects its flags.
  if (process.platform === "darwin") env.PATH = `/usr/bin:${env.PATH}`;
  cargo("--lib");
  const library = {
    darwin: "libsone_native.dylib",
    win32: "sone_native.dll",
  }[process.platform];
  const output = join(here, "sone.node");
  // Replace by rename: overwriting a loaded library in place crashes macOS.
  copyFileSync(
    join(target, "release", library ?? "libsone_native.so"),
    `${output}.tmp`,
  );
  if (process.platform !== "win32") {
    const [tool, flag] =
      process.platform === "darwin"
        ? ["/usr/bin/strip", "-x"]
        : ["strip", "--strip-unneeded"];
    execFileSync(tool, [flag, `${output}.tmp`], { stdio: "inherit" });
  }
  renameSync(`${output}.tmp`, output);
  console.log(`Built ${output}`);
}

if (process.argv[2] === "wasm") buildWasm();
else buildAddon();
