import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Sone uses no system fonts, so every suite needs fonts registered
    // before it renders or measures anything.
    setupFiles: ["./test/fixtures/setup.ts"],
    // WebAssembly rendering is several times slower on a CI runner than on a
    // dev machine; the 5s default is too tight for the render-heavy suites.
    testTimeout: 30_000,
  },
});
