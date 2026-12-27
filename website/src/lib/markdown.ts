/** Changes that make the files in `docs`, which GitHub shows too, pages of this site. */
import { highlight } from "./highlight.ts";
import { copyButton } from "./icons.ts";
import { pages, repositoryUrl } from "./site.ts";

// biome-ignore lint/suspicious/noExplicitAny: trees of two kinds, of which little is used
type Node = any;

function walk(node: Node, visit: (node: Node) => Node | undefined) {
  if (!Array.isArray(node.children)) return;
  node.children = node.children.map((child: Node) => {
    const changed = visit(child) ?? child;
    if (changed === child) walk(child, visit);
    return changed;
  });
}

/** The layout has the title. */
export const removeTitle = () => (tree: Node) => {
  const index = tree.children.findIndex(
    (node: Node) => node.type === "heading" && node.depth === 1,
  );
  if (index >= 0) tree.children.splice(index, 1);
};

const targets: Record<string, string> = {
  "README.md#quick-start": "/#install",
  "docs/README.md": "/",
  docs: "/",
  examples: "/examples",
  ...Object.fromEntries(
    pages.flatMap((page) =>
      "source" in page ? [[page.source, `/${page.id}`]] : [],
    ),
  ),
};

/** Where a link in the file at `from` leads on this site, or else on GitHub. */
export function resolveLink(url: string, from: string) {
  if (/^(?:[a-z]+:|#|\/)/.test(url)) return url;
  const { pathname, hash } = new URL(url, `file:///${from}`);
  const path = pathname.slice(1).replace(/\/$/, "");
  if (path + hash in targets) return targets[path + hash];
  return path in targets
    ? targets[path] + hash
    : `${repositoryUrl}/blob/main/${path}${hash}`;
}

export const siteLinks = () => (tree: Node, file: { path?: string }) => {
  const from =
    file.path?.split(/[\\/]/).at(-2) === "docs"
      ? `docs/${file.path.split(/[\\/]/).at(-1)}`
      : "MIGRATION.md";
  walk(tree, (node) => {
    if (node.type !== "link") return;
    node.url = resolveLink(node.url, from);
    if (/^https?:/.test(node.url)) {
      node.data = { hProperties: { target: "_blank", rel: "noopener" } };
    }
  });
};

export const codeFigure = (code: string, language?: string | null) =>
  `<figure class="code" data-code>${copyButton}<pre><code>${highlight(code, language ?? "")}</code></pre></figure>`;

export const codeBlocks = () => (tree: Node) => {
  walk(tree, (node) =>
    node.type === "code"
      ? { type: "html", value: codeFigure(node.value, node.lang) }
      : undefined,
  );
};

/** The name alone is the address of a function, not all of its parameters too. */
export const shortIds = () => (tree: Node) => {
  const used = new Set<string>();
  walk(tree, (node) => {
    const code = /^h[2-6]$/.test(node.tagName ?? "") && node.children[0];
    if (code?.tagName !== "code") return;
    const name = code.children[0].value.replace(/\W.*$/s, "").toLowerCase();
    if (!name || used.has(name)) return;
    used.add(name);
    node.properties.id = name;
  });
};

/** Tables can be wider than a small screen. */
export const tables = () => (tree: Node) => {
  walk(tree, (node) =>
    node.tagName === "table"
      ? {
          type: "element",
          tagName: "div",
          properties: {
            className: ["table"],
            tabIndex: 0,
            role: "region",
            ariaLabel: "Table",
          },
          children: [node],
        }
      : undefined,
  );
};
