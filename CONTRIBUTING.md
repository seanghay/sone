# Contributing to Sone

Thanks for helping. For anything larger than a small fix, please open an issue first so we can agree on the approach.

## Setup

You need Node.js 22.12 or later, [rustup](https://rustup.rs), Ninja, Python 3 and Clang. rustup installs the Rust version that `rust-toolchain.toml` names.

```shell
npm ci
npm run build:native
npm test
```

The first native build may compile Skia, which takes several minutes. Later builds take seconds.

If you only change TypeScript, you still need an engine to run the tests. It is not included in the repository.

The WebAssembly build also needs [Emscripten](https://emscripten.org) 4.0.23, exactly, and Rust's `wasm32-unknown-emscripten` target.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Bundle the TypeScript to `dist/` |
| `npm run build:native` | Build the Node.js addon |
| `npm run build:wasm` | Build the WebAssembly module |
| `npm test` | Run the tests on the native addon |
| `npm run test:wasm` | Run the same tests on WebAssembly |
| `npm run test:visual` | Draw the scenes in `test/visual/scenes/` and compare them with `test/visual/expected/` |
| `npm run test:runtimes` | Check that the package works in Chrome and Cloudflare Workers; needs `npm install --no-save miniflare@4` and `npm run build` |
| `npm run test:bundlers` | Check that apps made with Vite, webpack, Next.js and Wrangler work without configuration; needs both engines and `npm run build` |
| `npm run test:docs` | Run the examples and the code in the documentation; needs `npm run build` |
| `cargo test --release` | Run the Rust tests |
| `npm run lint` | Check formatting, lint rules and types |
| `npm run format` | Format TypeScript and Rust |
| `npm run docs` | Write `docs/api.md` from the types and comments in `src/` |
| `npm run bench` | Run the benchmarks |

On macOS, run the Rust tests with `PATH="/usr/bin:$PATH"`, because Skia's build needs Apple's `libtool`.

## Repository layout

| Path | Contents |
|---|---|
| `src/` | The TypeScript package: public API, tree preparation and engine loading |
| `crates/sone/` | The Rust engine: layout, text, drawing and export |
| `docs/`, `examples/` | The documentation, and whole documents to start from |
| `website/` | [sone.seanghay.com](https://sone.seanghay.com), which shows the guides in `docs/`. See its README |
| `prebuilt/` | Where engine builds are written |
| `scripts/` | Build, release, benchmark and test runners |
| `test/` | Tests, in folders that mirror `src/` |
| `test/visual/` | Scenes, and the images and PDFs they should produce |

A render goes through these steps:

```
src/nodes  →  src/render  →  JSON  →  engine: layout → text → paint  →  PDF, PNG, …
```

The engine has two bindings, `node.rs` and `wasm.rs` in `crates/sone/src/bindings/`. A change to one usually needs the same change in the other, and in `src/engine/`.

## Pull requests

- Add a test for each bug fix or new feature.
- If the output changes on purpose, run `npm run test:visual -- --update` and include the new images. CI fails when a scene no longer looks as expected; it attaches the images that differ.
- Update `CHANGELOG.md` when users would notice the change, and the guides in `docs/` when they say something else. If you change a type or its comment, run `npm run docs`.
- Start commit messages with a [conventional](https://www.conventionalcommits.org) prefix such as `feat:` or `fix:`.

Two rules protect users:

- Sone never uses system fonts, so output is the same on every machine.
- An SVG can be untrusted. It must never read files or fetch URLs, and its size stays capped.

## Releasing

For maintainers. CI builds and tests everything and puts the packages on npm as *staged*, where only you can see them. They become public when you approve them.

1. Set the version, for example with `npm version 2.1.0-beta.1 --no-git-tag-version`, and update the changelog. Push that to `main`.
2. Publish a GitHub release with the tag `v2.1.0-beta.1`. Versions with a `-` get npm's `next` tag, so `npm install sone` does not install them; all others get `latest`.
3. When the workflow is done, open **Staged Packages** on npmjs.com, or run `npm stage list`. Approve the five `sone-<platform>` packages first and `sone` last, because it needs them.

The workflow may stage packages if each of them has a [trusted publisher](https://docs.npmjs.com/trusted-publishers) for `release.yaml` in this repository. npm can only set that up for packages that exist, so a new one needs the secret `NPM_TOKEN` the first time: a granular token with **Read and write (stage only)** for all packages. Such tokens last 90 days at most.

After changing the engine's dependencies, run `node scripts/licenses.mjs`. It collects the licences of everything in the engine, which every package has to contain.
