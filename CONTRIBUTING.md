# Contributing to Sone

Thanks for helping. For anything larger than a small fix, please open an issue first so we can agree on the approach.

## Setup

You need Node.js 20 or later, [rustup](https://rustup.rs), Ninja, Python 3 and Clang. rustup installs the Rust version that `rust-toolchain.toml` names.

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
| `cargo test --release` | Run the Rust tests |
| `npm run lint` | Check formatting, lint rules and types |
| `npm run format` | Format TypeScript and Rust |
| `npm run bench` | Run the benchmarks |

On macOS, run the Rust tests with `PATH="/usr/bin:$PATH"`, because Skia's build needs Apple's `libtool`.

## Repository layout

| Path | Contents |
|---|---|
| `src/` | The TypeScript package: public API, tree preparation and engine loading |
| `crates/sone/` | The Rust engine: layout, text, drawing and export |
| `prebuilt/` | Where engine builds are written |
| `scripts/` | Build, release, benchmark and test runners |
| `test/` | Tests, in folders that mirror `src/` |
| `test/visual/` | Scenes, and the images and PDFs they should produce |
| `docs/` | The documentation site, and `reference.md` |
| `examples/` | Complete projects that use Sone |

A render goes through these steps:

```
src/nodes  →  src/render  →  JSON  →  engine: layout → text → paint  →  PDF, PNG, …
```

The engine has two bindings, `node.rs` and `wasm.rs` in `crates/sone/src/bindings/`. A change to one usually needs the same change in the other, and in `src/engine/`.

## Pull requests

- Add a test for each bug fix or new feature.
- If the output changes on purpose, run `npm run test:visual -- --update` and include the new images. CI fails when a scene no longer looks as expected; it attaches the images that differ.
- Update `docs/reference.md` and `CHANGELOG.md` when users would notice the change.
- Start commit messages with a [conventional](https://www.conventionalcommits.org) prefix such as `feat:` or `fix:`.

Two rules protect users:

- Sone never uses system fonts, so output is the same on every machine.
- An SVG can be untrusted. It must never read files or fetch URLs, and its size stays capped.

## Releasing

For maintainers: update the version in `package.json` and the changelog, then publish a GitHub release. CI builds the engine for each platform, runs all tests and publishes the packages to npm.
