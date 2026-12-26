//! Sone's engine as a Node.js addon. `wasm.rs` is the WebAssembly build.
mod engine;
#[cfg(not(test))]
mod highlight;
#[cfg(not(test))]
mod node;
