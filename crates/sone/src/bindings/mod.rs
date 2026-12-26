//! How JavaScript reaches the engine. A change to one binding usually needs the
//! same change in the other.
#[cfg(not(any(test, target_os = "emscripten")))]
mod node;
#[cfg(target_os = "emscripten")]
mod wasm;
#[cfg(not(target_os = "emscripten"))]
mod worker;
