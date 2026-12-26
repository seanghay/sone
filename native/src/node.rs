//! Node.js binding.
use napi::bindgen_prelude::*;
use napi_derive::napi;
use skia_safe::{Image, Picture};

use crate::{
    engine::{
        css,
        document::{self, Document},
        paint::{
            export::{self, Format, Page},
            images,
            stream::{self, Resources},
        },
        text::fonts::Fonts,
    },
    highlight::Highlighter,
};

fn fail(message: impl Into<String>) -> Error {
    Error::from_reason(message.into())
}

fn deleted() -> Error {
    fail("This object has been deleted.")
}

/// Grammars and themes for syntax highlighting.
#[napi]
pub struct NativeHighlighter(Highlighter);

#[napi]
impl NativeHighlighter {
    #[napi(constructor)]
    pub fn new(source: String) -> Result<Self> {
        Highlighter::new(&source).map(Self).map_err(fail)
    }

    /// Styled tokens of each line, as JSON.
    #[napi]
    pub fn tokens(&mut self, code: String, language: String, theme: u32) -> Result<String> {
        let tokens = self.0.tokens(&code, &language, theme as usize);
        tokens.map_err(fail)
    }
}

/// Registered fonts and their caches. JS keeps one for the whole process.
#[napi]
pub struct NativeFonts(Fonts);

#[napi]
impl NativeFonts {
    #[napi(constructor)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Self {
        Self(Fonts::new())
    }

    /// False when the data is not a font.
    #[napi]
    pub fn register(&mut self, family: String, bytes: &[u8]) -> bool {
        self.0.register(&family, bytes)
    }

    #[napi]
    pub fn unregister(&mut self, family: String) {
        self.0.unregister(&family);
    }

    #[napi]
    pub fn reset(&mut self) {
        self.0.reset();
    }

    #[napi]
    pub fn has(&self, family: String) -> bool {
        self.0.has(&family)
    }

    /// Lay out a resolved node tree. Photos refer to `images` by index.
    #[napi]
    pub fn layout(
        &mut self,
        json: String,
        images: Vec<ClassInstance<'_, NativeImage>>,
        width: Option<f64>,
        height: Option<f64>,
    ) -> Result<NativeDocument> {
        let images = images
            .iter()
            .map(|i| i.image.clone().ok_or_else(deleted))
            .collect::<Result<_>>()?;
        let single = |n: Option<f64>| n.map(|n| n as f32);
        let document = Document::new(&mut self.0, &json, images, single(width), single(height))
            .map_err(fail)?;
        let (width, height) = document.size();
        Ok(NativeDocument {
            document: Some(document),
            width: width as f64,
            height: height as f64,
        })
    }

    /// Record the document, or the page of it that `page` describes: width,
    /// height, x, y and optionally the top and height of a band to clip to.
    #[napi]
    pub fn draw(
        &mut self,
        document: &NativeDocument,
        page: Vec<f64>,
        background: Option<String>,
    ) -> Result<NativePicture> {
        let page: Vec<f32> = page.into_iter().map(|n| n as f32).collect();
        let page = document::Page::new(&page).map_err(fail)?;
        let document = document.document.as_ref().ok_or_else(deleted)?;
        document
            .draw(&mut self.0, &page, background.as_deref())
            .map(|picture| NativePicture(Some(picture)))
            .map_err(fail)
    }
}

#[napi]
pub struct NativeDocument {
    document: Option<Document>,
    #[napi(readonly)]
    pub width: f64,
    #[napi(readonly)]
    pub height: f64,
}

#[napi]
impl NativeDocument {
    /// Offsets at which each page after the first begins.
    #[napi]
    pub fn breaks(&self, page_height: f64) -> Result<Vec<f64>> {
        let document = self.document.as_ref().ok_or_else(deleted)?;
        let breaks = document.breaks(page_height as f32);
        Ok(breaks.into_iter().map(f64::from).collect())
    }

    /// Geometry of every node, as JSON.
    #[napi]
    pub fn metadata(&self) -> Result<String> {
        let document = self.document.as_ref().ok_or_else(deleted)?;
        Ok(document.metadata())
    }

    /// Free the layout now rather than when the wrapper is collected.
    #[napi]
    pub fn dispose(&mut self) {
        self.document = None;
    }
}

/// Parse CSS gradients into a JSON tree.
#[napi]
pub fn parse_gradients(source: String) -> Result<String> {
    css::gradients(&source).map(|v| v.to_string()).map_err(fail)
}

/// Left, top, right and bottom of SVG path data.
#[napi]
pub fn path_bounds(source: String) -> Result<Vec<f64>> {
    css::path_bounds(&source).map(Into::into).map_err(fail)
}

/// Returns null when the path data is invalid.
#[napi]
pub fn parse_svg_path(source: String) -> Option<Float32Array> {
    stream::svg_path(&source).map(Into::into)
}

#[napi]
pub struct NativeImage {
    image: Option<Image>,
    #[napi(readonly)]
    pub width: i32,
    #[napi(readonly)]
    pub height: i32,
}

#[napi]
impl NativeImage {
    fn wrap(image: Image) -> Self {
        Self {
            width: image.width(),
            height: image.height(),
            image: Some(image),
        }
    }

    /// Free the pixels now rather than when the wrapper is collected.
    #[napi]
    pub fn dispose(&mut self) {
        self.image = None;
    }
}

/// Returns null when the format is not recognised.
#[napi]
pub fn decode_image(bytes: &[u8]) -> Option<NativeImage> {
    images::decode(bytes).map(NativeImage::wrap)
}

#[napi]
pub fn rasterize_svg(markup: String) -> Result<NativeImage> {
    images::rasterize_svg(&markup)
        .map(NativeImage::wrap)
        .map_err(fail)
}

#[napi]
pub struct NativePicture(Option<Picture>);

#[napi]
impl NativePicture {
    #[napi]
    pub fn dispose(&mut self) {
        self.0 = None;
    }

    fn page(&self, width: f64, height: f64) -> Result<Page> {
        Ok(Page {
            picture: self.0.clone().ok_or_else(deleted)?,
            width: width as f32,
            height: height as f32,
        })
    }

    #[napi]
    pub fn export(
        &self,
        width: f64,
        height: f64,
        format: String,
        quality: u32,
        density: f64,
    ) -> Result<Uint8Array> {
        let format = Format::parse(&format).map_err(fail)?;
        export::export(&self.page(width, height)?, format, quality, density as f32)
            .map(Into::into)
            .map_err(fail)
    }

    #[napi(ts_return_type = "Promise<Uint8Array>")]
    pub fn export_async(
        &self,
        width: f64,
        height: f64,
        format: String,
        quality: u32,
        density: f64,
    ) -> Result<AsyncTask<ExportTask>> {
        Ok(AsyncTask::new(ExportTask {
            pages: vec![self.page(width, height)?],
            single: Some((
                Format::parse(&format).map_err(fail)?,
                quality,
                density as f32,
            )),
        }))
    }
}

pub struct ExportTask {
    pages: Vec<Page>,
    /// Format, quality and density, or `None` to combine the pages into a PDF.
    single: Option<(Format, u32, f32)>,
}

impl Task for ExportTask {
    type Output = Vec<u8>;
    type JsValue = Uint8Array;

    fn compute(&mut self) -> Result<Self::Output> {
        match self.single {
            Some((format, quality, density)) => {
                export::export(&self.pages[0], format, quality, density)
            }
            None => export::to_pdf(&self.pages),
        }
        .map_err(fail)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output.into())
    }
}

fn collect_pages(
    pictures: Vec<ClassInstance<'_, NativePicture>>,
    sizes: &[f64],
) -> Result<Vec<Page>> {
    if sizes.len() != pictures.len() * 2 {
        return Err(fail("Each PDF page needs a width and a height."));
    }
    pictures
        .iter()
        .zip(sizes.chunks_exact(2))
        .map(|(picture, size)| picture.page(size[0], size[1]))
        .collect()
}

/// One page per picture. `sizes` holds width and height pairs.
#[napi]
pub fn pictures_to_pdf(
    pictures: Vec<ClassInstance<'_, NativePicture>>,
    sizes: Vec<f64>,
) -> Result<Uint8Array> {
    export::to_pdf(&collect_pages(pictures, &sizes)?)
        .map(Into::into)
        .map_err(fail)
}

#[napi(ts_return_type = "Promise<Uint8Array>")]
pub fn pictures_to_pdf_async(
    pictures: Vec<ClassInstance<'_, NativePicture>>,
    sizes: Vec<f64>,
) -> Result<AsyncTask<ExportTask>> {
    Ok(AsyncTask::new(ExportTask {
        pages: collect_pages(pictures, &sizes)?,
        single: None,
    }))
}

#[napi]
pub fn record(
    commands: &[f32],
    bounds: &[f32],
    images: Vec<ClassInstance<'_, NativeImage>>,
    pictures: Vec<ClassInstance<'_, NativePicture>>,
) -> Result<NativePicture> {
    let resources = Resources {
        images: images
            .iter()
            .map(|i| i.image.as_ref().ok_or_else(deleted))
            .collect::<Result<_>>()?,
        pictures: pictures
            .iter()
            .map(|p| p.0.as_ref().ok_or_else(deleted))
            .collect::<Result<_>>()?,
    };
    stream::record(commands, bounds, &resources)
        .map(|picture| NativePicture(Some(picture)))
        .map_err(fail)
}
