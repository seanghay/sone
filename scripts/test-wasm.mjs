/** Run the test suite against the WebAssembly engine, as browsers use it. */
import { spawnSync } from "node:child_process";

const { status } = spawnSync(
  "npx",
  ["vitest", "--run", ...process.argv.slice(2)],
  {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, SONE_ENGINE: "wasm" },
  },
);
process.exit(status ?? 1);
