# Browsers and edge runtimes

Outside Node.js, the same engine runs as WebAssembly, with the same API, formats and results. The file `sone.wasm` is 8 MB, or 3.3 MB compressed with gzip. In a browser it is loaded when you first load a font or render.

Browsers need WebAssembly SIMD: Chrome 91, Firefox 89 or Safari 16.4.

## Bundlers and frameworks

These work without configuration, and Sone's tests build an app with each of them:

| Tool | Engine |
|---|---|
| Vite 5 to 8, and webpack 5 | WebAssembly in the browser |
| Next.js | WebAssembly in the browser and in edge routes, native on the server |
| Wrangler, for Cloudflare Workers | WebAssembly |

If you deploy a Next.js app that is built with webpack, which was the default before Next.js 16, keep Sone out of the bundle, or its engine is not deployed:

```js
// next.config.js
export default { serverExternalPackages: ["sone"] };
```

## In a browser

Fonts and images are URLs or bytes:

```js
import { Column, Font, sone, Text } from "sone";

await Font.load("Inter", "/fonts/Inter.ttf");

const png = await sone(Column(Text("Hello").size(40)).padding(20)).png();
const image = new Image();
image.src = URL.createObjectURL(new Blob([png], { type: "image/png" }));
document.body.append(image);
```

Fonts and images from another site need its permission (CORS), as with `fetch()`.

A large document can block the page while it is drawn. Render in a [Web Worker](https://developer.mozilla.org/docs/Web/API/Web_Workers_API) if that matters.

## Cloudflare Workers

```js
import { Font, sone, Text } from "sone";

export default {
  async fetch(request, env) {
    if (!Font.has("Inter")) {
      const font = await env.ASSETS.fetch(new URL("/Inter.ttf", request.url));
      await Font.load("Inter", await font.arrayBuffer());
    }
    const png = await sone(Text("Hello").size(40)).png();
    return new Response(png, { headers: { "content-type": "image/png" } });
  },
};
```

There are no files in a Worker. Fetch fonts and images, or keep them in [static assets](https://developers.cloudflare.com/workers/static-assets/) as here.

## If the engine is not found

Some bundlers, such as esbuild, do not copy `sone.wasm`. Copy it from `node_modules/sone/prebuilt/sone.wasm` to where your site can serve it, and say where it is before anything else:

```js
import { configureSkia } from "sone";

configureSkia({ wasmFile: "/assets/sone.wasm" });
```

It has to be from the version of Sone you have installed.

In a monorepo, Vite before version 8 can miss the file in development. Add `optimizeDeps: { exclude: ["sone"] }` to its configuration.

A bundle for Node.js does not contain the engine. Mark `sone` as external, for example with `--external:sone` in esbuild, and install it next to the bundle.

## Node.js without the native engine

There are native engines for macOS, for Windows on x64, and for Linux with glibc. Everywhere else, such as on Alpine, Node.js uses WebAssembly by itself. It gives the same results, but is slower and blocks the thread while it draws. `SONE_ENGINE=wasm` or `configureSkia({ engine: "wasm" })` chooses it where both work.
