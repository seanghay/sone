/**
 * Font registration.
 *
 * System fonts are never used and none are bundled: every typeface has to be
 * registered. Without any, the engine refuses to render text.
 */

import { engine } from "./load.ts";
import type { NativeFonts } from "./types.ts";

/** CSS generic families, which all mean the first registered family. */
export const GENERIC_FAMILIES = new Set([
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

export class FontRegistry {
  private native: NativeFonts | null = null;

  /** The engine's side of the registry; needs a loaded engine. */
  engine(): NativeFonts {
    this.native ??= new (engine().NativeFonts)();
    return this.native;
  }

  register(family: string, bytes: Uint8Array): void {
    if (!this.engine().register(family, bytes)) {
      throw new SoneFontError(
        `Failed to parse font data for ${JSON.stringify(family)}. Is the file a valid TTF, OTF, WOFF or WOFF2?`,
      );
    }
  }

  // Nothing can be registered before the engine has loaded.

  unregister(family: string): void {
    this.native?.unregister(family);
  }

  reset(): void {
    this.native?.reset();
  }

  has(family: string): boolean {
    return this.native?.has(family) ?? false;
  }
}
