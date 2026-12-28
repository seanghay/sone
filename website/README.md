# Sone's website

An [Astro](https://astro.build) site for [sone.seanghay.com](https://sone.seanghay.com). It builds to plain files, which any host can serve.

The site uses Sone from this repository, so build that first, as in [CONTRIBUTING.md](../CONTRIBUTING.md):

```bash
npm ci && npm run build:native && npm run build:wasm && npm run build
```

Then, in this folder:

```bash
npm ci
npm run dev      # http://localhost:4321
npm run build    # Writes dist/, and checks that links lead somewhere
npm run check    # Types
```

## On Vercel

`vercel.json` has the settings; the project's Root Directory has to be `website`. Vercel does not build Sone. It installs the newest version from npm that is not newer than the one in `../package.json`, so the examples and the playground run what people can install. After approving a release on npm, deploy again to use it.

## Where things are

- The guides, the API reference and the migration page are the files in `../docs` and `../MIGRATION.md`. Change them there. `src/lib/site.ts` lists the pages.
- `src/examples` has the examples. Each is a module like any other: its default export is drawn, and `options` is the second argument of `sone()`. To show a new one, add it to `src/lib/examples.ts`.
- The build draws the examples with Sone. The home page and the playground draw them again in the browser when someone changes them, in a worker (`src/scripts/worker.ts`).
- `src/lib/fonts.ts` lists the fonts for the examples. The worker loads the same ones.

[NOTICE.md](NOTICE.md) has the licenses of what the site is built on.
