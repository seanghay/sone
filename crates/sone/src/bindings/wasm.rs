//! WebAssembly binding, driven by `src/engine/wasm.ts`.
//!
//! A plain C interface: objects are integer handles (0 is null), and anything
//! variable-sized is left in a result buffer. A function returning a length
//! returns -1 on failure, with the message in that buffer.
use std::{cell::RefCell, rc::Rc, slice};

use skia_safe::Data;

use crate::{
    css::{self, length::Length},
    document::{self, Document},
    error::Result,
    paint::{
        export::{self, Format, Page},
        images::{self, Graphic},
        pdf::{to_pdf, Output},
        stream::{self, Resources},
        Drawing,
    },
    text::{fonts::Fonts, look::Look},
};

struct Table<T>(Vec<Option<T>>);

impl<T> Table<T> {
    const fn new() -> Self {
        Self(Vec::new())
    }

    fn insert(&mut self, value: T) -> u32 {
        if let Some(index) = self.0.iter().position(Option::is_none) {
            self.0[index] = Some(value);
            return index as u32 + 1;
        }
        self.0.push(Some(value));
        self.0.len() as u32
    }

    fn get(&self, handle: u32) -> Result<&T> {
        (handle as usize)
            .checked_sub(1)
            .and_then(|index| self.0.get(index)?.as_ref())
            .ok_or_else(|| "This object has been deleted.".into())
    }

    fn get_mut(&mut self, handle: u32) -> Result<&mut T> {
        (handle as usize)
            .checked_sub(1)
            .and_then(|index| self.0.get_mut(index)?.as_mut())
            .ok_or_else(|| "This object has been deleted.".into())
    }

    fn remove(&mut self, handle: u32) {
        if let Some(slot) = (handle as usize)
            .checked_sub(1)
            .and_then(|index| self.0.get_mut(index))
        {
            *slot = None;
        }
    }
}

type Shared = Rc<RefCell<Fonts>>;

struct State {
    fonts: Table<Shared>,
    /// With the fonts to draw them with, which may be deleted before them.
    documents: Table<(Shared, Document)>,
    images: Table<Graphic>,
    pictures: Table<Drawing>,
    result: Vec<u8>,
}

thread_local! {
    static STATE: RefCell<State> = const {
        RefCell::new(State {
            fonts: Table::new(),
            documents: Table::new(),
            images: Table::new(),
            pictures: Table::new(),
            result: Vec::new(),
        })
    };
}

fn with<T>(run: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|state| run(&mut state.borrow_mut()))
}

impl State {
    fn length(&mut self, outcome: Result<Vec<u8>>) -> i32 {
        match outcome {
            Ok(bytes) => {
                self.result = bytes;
                self.result.len() as i32
            }
            Err(message) => {
                self.result = message.into_bytes();
                -1
            }
        }
    }

    fn handle(&mut self, outcome: Result<u32>) -> u32 {
        outcome.unwrap_or_else(|message| {
            self.result = message.into_bytes();
            0
        })
    }
}

/// SAFETY for every use: JS passes a pointer from `sone_alloc` and the number of
/// elements it wrote there.
unsafe fn view<'a, T>(pointer: *const T, count: usize) -> &'a [T] {
    if count == 0 {
        &[]
    } else {
        slice::from_raw_parts(pointer, count)
    }
}

unsafe fn text<'a>(pointer: *const u8, count: usize) -> Result<&'a str> {
    std::str::from_utf8(view(pointer, count)).map_err(|error| error.to_string())
}

fn floats(values: &[f32]) -> Vec<u8> {
    values.iter().flat_map(|v| v.to_le_bytes()).collect()
}

#[no_mangle]
pub extern "C" fn sone_alloc(bytes: usize) -> *mut u64 {
    // u64 elements keep the block aligned for every type passed through it.
    let mut block = Vec::<u64>::with_capacity(bytes.div_ceil(8).max(1));
    let pointer = block.as_mut_ptr();
    std::mem::forget(block);
    pointer
}

#[no_mangle]
pub unsafe extern "C" fn sone_dealloc(pointer: *mut u64, bytes: usize) {
    drop(Vec::from_raw_parts(pointer, 0, bytes.div_ceil(8).max(1)));
}

#[no_mangle]
pub extern "C" fn sone_result() -> *const u8 {
    with(|s| s.result.as_ptr())
}

#[no_mangle]
pub extern "C" fn sone_result_length() -> usize {
    with(|s| s.result.len())
}

/// Release the result buffer; an exported image can be large.
#[no_mangle]
pub extern "C" fn sone_result_clear() {
    with(|s| s.result = Vec::new());
}

#[no_mangle]
pub extern "C" fn sone_free(kind: u32, handle: u32) {
    with(|s| match kind {
        0 => s.documents.remove(handle),
        1 => s.images.remove(handle),
        2 => s.pictures.remove(handle),
        _ => s.fonts.remove(handle),
    });
}

#[no_mangle]
pub extern "C" fn sone_fonts() -> u32 {
    with(|s| s.fonts.insert(Rc::new(RefCell::new(Fonts::new()))))
}

/// `weight` and `style` are for files that are wrong about theirs; 0 and nothing
/// leave it to the file.
#[no_mangle]
pub unsafe extern "C" fn sone_font_register(
    fonts: u32,
    family: *const u8,
    family_count: usize,
    bytes: *const u8,
    count: usize,
    style: *const u8,
    style_count: usize,
    weight: u32,
) -> i32 {
    let data = Data::new_copy(view(bytes, count));
    with(|s| {
        let outcome = (|| {
            let look = Look::new(weight, text(style, style_count)?)?;
            let fonts = s.fonts.get(fonts)?;
            let family = text(family, family_count)?;
            fonts.borrow_mut().register(family, data, look)
        })();
        s.length(outcome.map(|()| Vec::new()))
    })
}

#[no_mangle]
pub unsafe extern "C" fn sone_font_unregister(fonts: u32, family: *const u8, count: usize) {
    let family = text(family, count).unwrap_or_default();
    with(|s| {
        if let Ok(fonts) = s.fonts.get(fonts) {
            fonts.borrow_mut().unregister(family);
        }
    });
}

#[no_mangle]
pub extern "C" fn sone_font_reset(fonts: u32) {
    with(|s| {
        if let Ok(fonts) = s.fonts.get(fonts) {
            fonts.borrow_mut().reset();
        }
    });
}

/// `images` lists image handles. A NaN width or height is unset.
#[no_mangle]
pub unsafe extern "C" fn sone_layout(
    fonts: u32,
    json: *const u8,
    count: usize,
    images: *const u32,
    image_count: usize,
    width: f32,
    height: f32,
) -> u32 {
    with(|s| {
        let outcome = (|| {
            let images = view(images, image_count)
                .iter()
                .map(|h| s.images.get(*h).cloned())
                .collect::<Result<_>>()?;
            let set = |n: f32| Some(n).filter(|n| !n.is_nan());
            let json = text(json, count)?;
            let fonts = s.fonts.get(fonts)?.clone();
            let document = Document::new(
                &mut fonts.borrow_mut(),
                json,
                images,
                set(width),
                set(height),
            )?;
            Ok(s.documents.insert((fonts, document)))
        })();
        s.handle(outcome)
    })
}

#[no_mangle]
pub extern "C" fn sone_layout_width(document: u32) -> f32 {
    with(|s| s.documents.get(document).map_or(0., |(_, d)| d.size().0))
}

#[no_mangle]
pub extern "C" fn sone_layout_height(document: u32) -> f32 {
    with(|s| s.documents.get(document).map_or(0., |(_, d)| d.size().1))
}

/// What the user should know about the fonts, as a JSON list.
#[no_mangle]
pub extern "C" fn sone_layout_notes(document: u32) -> i32 {
    with(|s| {
        let document = s.documents.get(document);
        let json = document.map(|(_, d)| serde_json::json!(d.notes).to_string());
        s.length(json.map(String::into_bytes))
    })
}

/// `page` is described at `document::Page::new`. An empty background is none.
/// `output` is described at `Output`.
#[no_mangle]
pub unsafe extern "C" fn sone_draw(
    document: u32,
    page: *const f32,
    page_count: usize,
    background: *const u8,
    background_count: usize,
    output: u32,
) -> u32 {
    with(|s| {
        let outcome = (|| {
            let background = Some(text(background, background_count)?).filter(|b| !b.is_empty());
            let page = document::Page::new(view(page, page_count))?;
            let (fonts, document) = s.documents.get(document)?;
            let output = Output::new(output)?;
            let picture = document.draw(&mut fonts.borrow_mut(), &page, background, output)?;
            Ok(s.pictures.insert(picture))
        })();
        s.handle(outcome)
    })
}

/// Divide a document into pages: where each one after the first begins, and where
/// the last one ends.
#[no_mangle]
pub extern "C" fn sone_breaks(document: u32, page_height: f32) -> i32 {
    with(|s| {
        let document = s.documents.get_mut(document);
        let breaks = document.and_then(|(fonts, d)| d.breaks(&mut fonts.borrow_mut(), page_height));
        s.length(breaks.map(|b| floats(&b)))
    })
}

#[no_mangle]
pub extern "C" fn sone_metadata(document: u32) -> i32 {
    with(|s| {
        let document = s.documents.get(document);
        let json = document.map(|(_, d)| d.metadata().into_bytes());
        s.length(json)
    })
}

#[no_mangle]
pub unsafe extern "C" fn sone_gradients(source: *const u8, count: usize) -> i32 {
    let tree = text(source, count).and_then(css::gradients);
    with(|s| s.length(tree.map(|v| v.to_string().into_bytes())))
}

#[no_mangle]
pub unsafe extern "C" fn sone_path_bounds(source: *const u8, count: usize) -> i32 {
    let bounds = text(source, count).and_then(css::path_bounds);
    with(|s| s.length(bounds.map(|b| floats(&b.map(|n| n as f32)))))
}

#[no_mangle]
pub unsafe extern "C" fn sone_length(source: *const u8, count: usize) -> i32 {
    let length = text(source, count).and_then(Length::parse);
    with(|s| s.length(length.map(|l| floats(&[l.px, l.percent]))))
}

/// -1 when the path data is invalid.
#[no_mangle]
pub unsafe extern "C" fn sone_svg_path(source: *const u8, count: usize) -> i32 {
    let verbs = text(source, count).ok().and_then(stream::svg_path);
    with(|s| s.length(verbs.map(|v| floats(&v)).ok_or_else(String::new)))
}

#[no_mangle]
pub unsafe extern "C" fn sone_image(bytes: *const u8, count: usize) -> u32 {
    let image = images::decode(view(bytes, count));
    with(|s| image.map_or(0, |i| s.images.insert(i)))
}

#[no_mangle]
pub extern "C" fn sone_image_width(image: u32) -> i32 {
    with(|s| s.images.get(image).map_or(0, |i| i.size().0))
}

#[no_mangle]
pub extern "C" fn sone_image_height(image: u32) -> i32 {
    with(|s| s.images.get(image).map_or(0, |i| i.size().1))
}

#[no_mangle]
pub unsafe extern "C" fn sone_svg_image(markup: *const u8, count: usize) -> u32 {
    let image = text(markup, count).and_then(images::decode_svg);
    with(|s| {
        let outcome = image.map(|i| s.images.insert(i));
        s.handle(outcome)
    })
}

/// `handles` lists the images, then the pictures.
#[no_mangle]
pub unsafe extern "C" fn sone_record(
    commands: *const f32,
    count: usize,
    bounds: *const f32,
    handles: *const u32,
    images: usize,
    pictures: usize,
) -> u32 {
    with(|s| {
        let outcome = (|| {
            let all = view(handles, images + pictures);
            let (first, second) = all.split_at(images);
            let resources = Resources {
                images: first
                    .iter()
                    .map(|h| s.images.get(*h)?.pixels())
                    .collect::<Result<_>>()?,
                pictures: second
                    .iter()
                    .map(|h| s.pictures.get(*h))
                    .collect::<Result<_>>()?,
            };
            stream::record(view(commands, count), view(bounds, 4), &resources)
        })()
        .map(|picture| s.pictures.insert(picture));
        s.handle(outcome)
    })
}

fn page(s: &State, picture: u32, width: f32, height: f32) -> Result<Page> {
    Ok(Page {
        drawing: s.pictures.get(picture)?.clone(),
        width,
        height,
    })
}

#[no_mangle]
pub unsafe extern "C" fn sone_export(
    picture: u32,
    width: f32,
    height: f32,
    format: *const u8,
    format_count: usize,
    quality: u32,
    density: f32,
) -> i32 {
    with(|s| {
        let outcome = (|| {
            let format = Format::parse(text(format, format_count)?)?;
            export::export(&page(s, picture, width, height)?, format, quality, density)
        })();
        s.length(outcome)
    })
}

/// One page per picture; `sizes` holds width and height pairs. `options` is
/// JSON, or empty for none.
#[no_mangle]
pub unsafe extern "C" fn sone_pdf(
    pictures: *const u32,
    sizes: *const f32,
    count: usize,
    options: *const u8,
    options_count: usize,
) -> i32 {
    with(|s| {
        let outcome = view(pictures, count)
            .iter()
            .zip(view(sizes, count * 2).chunks_exact(2))
            .map(|(picture, size)| page(s, *picture, size[0], size[1]))
            .collect::<Result<Vec<_>>>()
            .and_then(|pages| to_pdf(&pages, text(options, options_count)?));
        s.length(outcome)
    })
}
