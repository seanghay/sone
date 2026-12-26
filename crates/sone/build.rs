/// Everything `src/engine/wasm.ts` calls. Keep in step with `src/bindings/wasm.rs`.
const WASM_EXPORTS: &[&str] = &[
    "alloc",
    "dealloc",
    "result",
    "result_length",
    "result_clear",
    "free",
    "fonts",
    "font_register",
    "font_unregister",
    "font_reset",
    "layout",
    "layout_width",
    "layout_height",
    "layout_notes",
    "draw",
    "breaks",
    "metadata",
    "gradients",
    "path_bounds",
    "length",
    "svg_path",
    "image",
    "image_width",
    "image_height",
    "svg_image",
    "record",
    "export",
    "pdf",
];

fn main() {
    // Skia links fontconfig for system fonts, which Sone never uses and minimal
    // systems lack. Only LLVM's linker drops a library whose callers are unused.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux") {
        println!("cargo:rustc-link-arg-cdylib=-fuse-ld=lld");
    }

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("emscripten") {
        napi_build::setup();
        return;
    }
    let exports: Vec<_> = WASM_EXPORTS.iter().map(|n| format!("_sone_{n}")).collect();
    for argument in [
        "-O3",
        "-sMODULARIZE=1",
        "-sEXPORT_ES6=1",
        "-sENVIRONMENT=web,worker",
        "-sALLOW_MEMORY_GROWTH=1",
        "-sMAXIMUM_MEMORY=4GB",
        // The default of 64 KB is not much for a tree of nodes. It comes first in
        // memory, as running out of it then stops instead of overwriting data.
        "-sSTACK_SIZE=1MB",
        "-Wl,--stack-first",
        "-sFILESYSTEM=0",
        "-sINVOKE_RUN=0",
        "-sEXPORT_NAME=createSone",
        "-sEXPORTED_RUNTIME_METHODS=HEAPU8",
        &format!("-sEXPORTED_FUNCTIONS={}", exports.join(",")),
    ] {
        println!("cargo:rustc-link-arg-bins={argument}");
    }
}
