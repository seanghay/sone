//! Sone's engine as a Node.js addon. `main.rs` is the WebAssembly build of the
//! same modules.
// Tests leave out the binding, and with it most of what uses the engine.
#![cfg_attr(test, allow(dead_code))]

mod bindings;
mod css;
mod doc;
mod document;
mod error;
#[cfg(not(test))]
mod highlight;
mod layout;
mod metadata;
mod paint;
mod text;
