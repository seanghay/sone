/**
 * Runs the code of an example. The build and the browser both use this, so what
 * is on the page is what the code draws.
 *
 * An example is a module: it imports from `sone`, has the node to draw as its
 * default export, and may export `options`, the second argument of `sone()`.
 */
import type { SoneNode, SoneRenderConfig } from "sone";

export interface Example {
  default: SoneNode;
  options?: SoneRenderConfig;
}

const AsyncFunction = (async () => {}).constructor as new (
  ...args: string[]
) => (...args: unknown[]) => Promise<void>;

export async function run(
  code: string,
  modules: Record<string, object>,
): Promise<Example> {
  const body = code
    .replace(
      /^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/gm,
      (_, names: string, from: string) =>
        `const {${names.replace(/\s+as\s+/g, ": ")}} = $import(${JSON.stringify(from)});`,
    )
    .replace(/^export\s+default\s/m, "$exports.default = ")
    .replace(/^export\s+const\s+(\w+)/gm, "const $1 = $exports.$1");
  const exported: Partial<Example> = {};
  await new AsyncFunction("$import", "$exports", body)((name: string) => {
    if (name in modules) return modules[name];
    throw new Error(
      `Only ${Object.keys(modules).join(" and ")} can be imported here, not ${name}.`,
    );
  }, exported);
  if (exported.default == null)
    throw new Error("Write `export default` before the node to draw.");
  return exported as Example;
}
