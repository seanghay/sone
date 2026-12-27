/** Node.js: the native addon from `crates/sone`, or WebAssembly without it. */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { NativeEngine } from "../engine/types.ts";
import type { Engine, Platform } from "./types.ts";

/** Bundlers and deployment tools follow this one to the files they must copy. */
const require = createRequire(import.meta.url);
/** They cannot see through this one, so Node.js itself loads the addon. */
const load = process
  .getBuiltinModule("node:module")
  .createRequire(import.meta.url);

/** Only glibc builds are published. Alpine and other musl systems have none. */
function hasGlibc(): boolean {
  const report = process.report?.getReport() as
    | { header?: { glibcVersionRuntime?: string } }
    | undefined;
  return report?.header?.glibcVersionRuntime != null;
}

/**
 * Where the addon is, from the package npm installed for this machine. Names are
 * written out for bundlers, and must match `PLATFORMS` in scripts/release.mjs.
 */
function installedAddon(): { default: URL } | undefined {
  try {
    switch (`${process.platform}-${process.arch}`) {
      case "darwin-arm64":
        return require("sone-darwin-arm64");
      case "darwin-x64":
        return require("sone-darwin-x64");
      case "win32-x64":
        return require("sone-win32-x64");
      case "linux-x64":
        return hasGlibc() ? require("sone-linux-x64-gnu") : undefined;
      case "linux-arm64":
        return hasGlibc() ? require("sone-linux-arm64-gnu") : undefined;
    }
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

const isMissing = (error: unknown) =>
  (error as { code?: string }).code === "MODULE_NOT_FOUND";

/** A build in this repository. Bundlers must not look for it. */
function localAddon(): NativeEngine | undefined {
  const name = "#native";
  try {
    return load(name);
  } catch (error) {
    const { code } = error as { code?: string };
    if (!isMissing(error) && code !== "ERR_PACKAGE_IMPORT_NOT_DEFINED") {
      throw error;
    }
  }
}

function loadNative(requested?: Engine): NativeEngine | undefined {
  const choice = requested ?? process.env.SONE_ENGINE;
  if (choice === "wasm") return;
  const path = process.env.SONE_NATIVE_PATH;
  let engine: NativeEngine | undefined;
  try {
    engine = path ? load(path) : localAddon();
    if (engine == null) {
      const file = installedAddon()?.default;
      if (file != null) engine = load(fileURLToPath(file));
    }
  } catch (error) {
    const reason = (error as Error).message.split("\n")[0];
    const message = `Failed to load Sone's native engine: ${reason}`;
    if (path || choice === "native") throw new Error(message, { cause: error });
    // Slower but equivalent, so not worth failing for.
    process.emitWarning(`${message}\nUsing WebAssembly instead.`);
    return;
  }
  if (engine == null && choice === "native") {
    throw new Error(
      `Sone's native engine is not installed for ${process.platform} ${process.arch}.`,
    );
  }
  // The process must not end while the engine's threads are still working.
  process.once("exit", () => engine?.shutdown?.());
  return engine;
}

export const platform: Platform = {
  readFile: async (src) => new Uint8Array(await readFile(src)),
  loadNative,
  async readWasm() {
    const url = new URL("../../prebuilt/sone.wasm", import.meta.url);
    // On servers, Next.js with webpack makes this a URL for pages.
    return readFile(url).catch(() => readFile(load.resolve("sone/sone.wasm")));
  },
};
