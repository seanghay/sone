//! Sone's engine as WebAssembly. `lib.rs` is the Node.js addon.
mod bindings;
mod css;
mod doc;
mod document;
mod error;
mod layout;
mod metadata;
mod paint;
mod text;

/// JavaScript calls the functions in `bindings/wasm.rs` instead.
fn main() {}
