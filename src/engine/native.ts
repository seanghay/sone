/**
 * Finding the native addon built from `crates/sone-engine`.
 */
import type { NativeEngine } from "./types.ts";

/** The published package holding the addon for this machine. */
function platformPackage(): string {
  const { platform, arch } = process;
  if (platform !== "linux") return `sone-${platform}-${arch}`;
  // Only glibc builds are published. Alpine and other musl systems do not find
  // a package under this name and use WebAssembly.
  const report = process.report?.getReport() as
    | { header?: { glibcVersionRuntime?: string } }
    | undefined;
  const libc = report?.header?.glibcVersionRuntime != null ? "gnu" : "musl";
  return `sone-${platform}-${arch}-${libc}`;
}

/** The addon is missing (`installed` is false), or there but does not load. */
export class NativeEngineError extends Error {
  readonly installed: boolean;
  constructor(message: string, installed: boolean) {
    super(message);
    this.name = "NativeEngineError";
    this.installed = installed;
  }
}

/**
 * Load the addon: `SONE_NATIVE_PATH` if set, else a local build, else the
 * package npm installed for this platform.
 */
export async function loadNative(): Promise<NativeEngine> {
  const { createRequire } = await import(/* @vite-ignore */ "node:module");
  const load = createRequire(import.meta.url);

  const override = process.env.SONE_NATIVE_PATH;
  const candidates = override ? [override] : ["#native", platformPackage()];

  const failures: string[] = [];
  let installed = Boolean(override);
  for (const candidate of candidates) {
    try {
      const engine = load(candidate) as NativeEngine;
      // The process must not end while the engine's threads are still working.
      process.once("exit", () => engine.shutdown?.());
      return engine;
    } catch (error) {
      if ((error as { code?: string }).code !== "MODULE_NOT_FOUND") {
        installed = true;
      }
      failures.push(`${candidate}: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  throw new NativeEngineError(
    `Failed to load Sone's native engine.\n${failures.join("\n")}`,
    installed,
  );
}
