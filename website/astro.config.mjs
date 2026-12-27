import { unified } from "@astrojs/markdown-remark";
import { defineConfig } from "astro/config";
import remarkGfm from "remark-gfm";
import {
  codeBlocks,
  removeTitle,
  shortIds,
  siteLinks,
  tables,
} from "./src/lib/markdown.ts";

// The engine of Node.js, which is not JavaScript, so Vite has to leave it alone.
const sone = ["sone", "sone/qrcode"];

export default defineConfig({
  site: "https://sone.seanghay.com",
  trailingSlash: "never",
  build: { format: "file" },
  devToolbar: { enabled: false },
  vite: {
    environments: {
      prerender: { resolve: { external: sone } },
      ssr: { resolve: { external: sone } },
    },
    // Its WebAssembly is found relative to the file it is in.
    optimizeDeps: { exclude: sone },
    worker: { format: "es" },
    build: { assetsInlineLimit: 0 },
    // The guides are in `docs`, next to this folder.
    server: { fs: { allow: [".."] } },
  },
  markdown: {
    syntaxHighlight: false,
    processor: unified({
      remarkPlugins: [remarkGfm, removeTitle, siteLinks, codeBlocks],
      rehypePlugins: [shortIds, tables],
    }),
  },
});
