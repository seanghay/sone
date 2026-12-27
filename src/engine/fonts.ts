/**
 * Font registration.
 *
 * System fonts are never used and none are bundled: every typeface has to be
 * registered. Without any, the engine refuses to render text.
 */

import { engine } from "./load.ts";
import type { NativeFonts } from "./types.ts";

/** CSS generic families, which all mean the first registered family. */
const GENERIC_FAMILIES = new Set([
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
]);

export class SoneFontError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SoneFontError";
  }
}

/** One set of fonts, and what lays out and draws with them. */
export class FontRegistry {
  private native: NativeFonts | null = null;
  private disposed = false;
  /** How many typefaces each family has. */
  private families = new Map<string, { faces: number }>();

  /** The engine's side of the registry; needs a loaded engine. */
  engine(): NativeFonts {
    if (this.disposed) throw new Error("This renderer has been disposed.");
    this.native ??= new (engine().NativeFonts)();
    return this.native;
  }

  /**
   * `weight` and `style` are for files that are wrong about theirs, and `range`
   * for those that are for some characters only.
   */
  async register(
    name: string,
    bytes: Uint8Array,
    weight?: number,
    style?: string,
    range?: string,
  ): Promise<void> {
    const native = this.engine();
    const family = this.families.get(name) ?? { faces: 0 };
    this.families.set(name, family);
    try {
      await native.register(name, bytes, weight, style, range);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new SoneFontError(
        `Cannot load a font file of ${JSON.stringify(name)}. ${reason}`,
      );
    }
    // If the family was removed meanwhile, this no longer counts for anything.
    family.faces++;
  }

  // Nothing can be registered before the engine has loaded.

  unregister(name: string): void {
    this.families.delete(name);
    this.native?.unregister(name);
  }

  reset(): void {
    this.families.clear();
    this.native?.reset();
  }

  has(name: string): boolean {
    return (this.families.get(name)?.faces ?? 0) > 0;
  }

  /** Refuse text in a font that is not there, which would be drawn in another. */
  check(names: Iterable<string>): void {
    const missing = [...names].filter(
      (name) => !GENERIC_FAMILIES.has(name) && !this.has(name),
    );
    if (missing.length === 0) return;
    const list = (all: string[]) =>
      all.map((name) => JSON.stringify(name)).join(", ");
    const loaded = [...this.families.keys()].filter((name) => this.has(name));
    throw new SoneFontError(
      `Text uses ${missing.length === 1 ? "a font that is" : "fonts that are"} not loaded: ${list(missing)}. ` +
        `${loaded.length > 0 ? `Loaded: ${list(loaded)}` : "No fonts are loaded"}. ` +
        "Load every font with Font.load(name, source) before rendering, or give it to createSone().",
    );
  }

  /** Renders in progress still finish. */
  dispose(): void {
    this.disposed = true;
    this.families.clear();
    this.native?.dispose();
    this.native = null;
  }
}
