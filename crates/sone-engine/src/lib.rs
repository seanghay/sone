//! Sone's engine as a Node.js addon. `wasm.rs` is the WebAssembly build.
// Tests leave out the binding, and with it most of what uses the engine.
#![cfg_attr(test, allow(dead_code))]

mod engine;
#[cfg(not(test))]
mod highlight;
#[cfg(not(test))]
mod node;
mod worker;
