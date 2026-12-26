//! Layout, text and drawing. `node.rs` and `wasm.rs` expose it to JS.
pub mod css;
pub mod doc;
pub mod document;
pub mod layout;
pub mod paint;
pub mod text;

/// Errors are messages for whoever called from JS.
pub type Result<T> = std::result::Result<T, String>;
