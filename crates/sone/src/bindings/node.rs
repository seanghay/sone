//! Node.js binding.
use std::cell::RefCell;

use napi::bindgen_prelude::*;
use napi_derive::napi;
use skia_safe::Data;

use crate::{
    bindings::worker::{Stop, Studio, Worker},
    css::{self, length::Length},
    document::{self, Document},
    error,
    highlight::Highlighter,
    paint::{
        self,
        export::{self, Format, Page},
        images::{self, Graphic},
        pdf::{to_pdf, Output},
        Drawing,
    },
    text::{look::Look, range::Ranges},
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

type Settle<T> = Box<dyn FnOnce(Env) -> Result<T>>;

/// Run `job` on the worker, giving JavaScript a promise for what `wrap` makes of
/// its result.
fn promise<'env, T, J: ToNapiValue + 'static>(
    env: &'env Env,
    worker: &Worker,
    job: impl FnOnce(&mut Studio) -> error::Result<T> + Send + 'static,
    wrap: impl FnOnce(T) -> J + Send + 'static,
) -> Result<Object<'env>>
where
    T: Send + 'static,
{
    let (deferred, promise) = env.create_deferred::<J, Settle<J>>()?;
    worker.run(job, move |outcome| match outcome {
        Ok(value) => deferred.resolve(Box::new(move |_| Ok(wrap(value)))),
        Err(message) => deferred.reject(fail(message)),
    });
    Ok(promise)
}

thread_local! {
    /// The workers of this JavaScript thread.
    static STOPS: RefCell<Vec<Stop>> = const { RefCell::new(Vec::new()) };
}

/// Stop the workers of this JavaScript thread. For when it is about to end:
/// Node.js runs cleanup hooks for its own workers, but not in `process.exit()`.
#[napi]
pub fn shutdown() {
    for stop in STOPS.take() {
        stop.stop();
    }
}

/// Registered fonts and their caches, with a thread of their own to lay out and
/// draw on. Calls take effect in the order they are made.
#[napi]
pub struct NativeFonts(Option<Worker>);

#[napi]
impl NativeFonts {
    #[napi(constructor)]
    pub fn new(env: Env) -> Result<Self> {
        let (worker, stop) = Worker::start().map_err(|error| fail(error.to_string()))?;
        STOPS.with_borrow_mut(|stops| {
            if stops.is_empty() {
                env.add_env_cleanup_hook((), |_| shutdown())?;
            }
            stops.retain(|stop| !stop.is_finished());
            stops.push(stop);
            Ok::<_, Error>(())
        })?;
        Ok(Self(Some(worker)))
    }

    fn worker(&self) -> Result<&Worker> {
        self.0.as_ref().ok_or_else(deleted)
    }

    /// `weight` and `style` are for files that are wrong about theirs, and `range`
    /// for those that are for some characters only.
    #[napi(ts_return_type = "Promise<void>")]
    pub fn register<'env>(
        &self,
        env: &'env Env,
        family: String,
        bytes: &[u8],
        weight: Option<u32>,
        style: Option<String>,
        range: Option<String>,
    ) -> Result<Object<'env>> {
        let data = Data::new_copy(bytes);
        let range = range.map(|range| Ranges::parse(&range)).transpose();
        let range = range.map_err(fail)?;
        let look = Look::new(weight.unwrap_or(0), style.as_deref().unwrap_or("")).map_err(fail)?;
        let job = move |studio: &mut Studio| studio.fonts.register(&family, data, look, range);
        promise(env, self.worker()?, job, |()| ())
    }

    #[napi]
    pub fn unregister(&self, family: String) -> Result<()> {
        let job = move |studio: &mut Studio| {
            studio.fonts.unregister(&family);
            Ok(())
        };
        self.worker()?.run(job, |_| ());
        Ok(())
    }

    #[napi]
    pub fn reset(&self) -> Result<()> {
        let job = |studio: &mut Studio| {
            studio.fonts.reset();
            Ok(())
        };
        self.worker()?.run(job, |_| ());
        Ok(())
    }

    /// Lay out a resolved node tree. Photos refer to `images` by index.
    #[napi(ts_return_type = "Promise<NativeDocument>")]
    pub fn layout<'env>(
        &self,
        env: &'env Env,
        json: String,
        images: Vec<ClassInstance<'_, NativeImage>>,
        width: Option<f64>,
        height: Option<f64>,
    ) -> Result<Object<'env>> {
        let images = images
            .iter()
            .map(|i| i.image.clone().ok_or_else(deleted))
            .collect::<Result<Vec<_>>>()?;
        let single = |n: Option<f64>| n.map(|n| n as f32);
        let (width, height) = (single(width), single(height));
        let worker = self.worker()?.clone();
        let job = move |studio: &mut Studio| {
            let mut document = Document::new(&mut studio.fonts, &json, images, width, height)?;
            let (width, height) = document.size();
            Ok(NativeDocument {
                notes: std::mem::take(&mut document.notes),
                id: studio.keep(document),
                worker,
                width: width as f64,
                height: height as f64,
            })
        };
        promise(env, self.worker()?, job, |document| document)
    }

    /// Let go of the fonts and the thread, once the work already asked for and
    /// the documents still in use are done.
    #[napi]
    pub fn dispose(&mut self) {
        self.0 = None;
    }
}

/// A document on the worker.
#[napi]
pub struct NativeDocument {
    id: u32,
    worker: Worker,
    #[napi(readonly)]
    pub width: f64,
    #[napi(readonly)]
    pub height: f64,
    /// What the user should know about the fonts, each once.
    #[napi(readonly)]
    pub notes: Vec<String>,
}

#[napi]
impl NativeDocument {
    /// Record the document, or the page of it that `page` describes: width,
    /// height, x, y and optionally the top and height of a band to clip to, and
    /// where the part starts and ends that is on no other page. `output` says
    /// what the picture is for, and `density` how many pixels there are to one of
    /// the layout, or 0 if it has none.
    #[napi(ts_return_type = "Promise<NativePicture>")]
    pub fn draw<'env>(
        &self,
        env: &'env Env,
        page: Vec<f64>,
        background: Option<String>,
        output: Option<u32>,
        density: Option<f64>,
    ) -> Result<Object<'env>> {
        let page: Vec<f32> = page.into_iter().map(|n| n as f32).collect();
        let page = document::Page::new(&page).map_err(fail)?;
        let output = Output::new(output.unwrap_or(0)).map_err(fail)?;
        let id = self.id;
        let job = move |studio: &mut Studio| {
            let (document, fonts) = studio.open(id)?;
            let density = density.unwrap_or(1.) as f32;
            document.draw(fonts, &page, background.as_deref(), output, density)
        };
        promise(env, &self.worker, job, |picture| {
            NativePicture(Some(picture))
        })
    }

    /// Divide it into pages: where each one after the first begins, and where the
    /// last one ends.
    #[napi(ts_return_type = "Promise<number[]>")]
    pub fn breaks<'env>(&self, env: &'env Env, page_height: f64) -> Result<Object<'env>> {
        let id = self.id;
        let job = move |studio: &mut Studio| {
            let (document, fonts) = studio.open(id)?;
            document.breaks(fonts, page_height as f32)
        };
        promise(env, &self.worker, job, |breaks| {
            breaks.into_iter().map(f64::from).collect::<Vec<_>>()
        })
    }

    /// Geometry of every node, as JSON.
    #[napi(ts_return_type = "Promise<string>")]
    pub fn metadata<'env>(&self, env: &'env Env) -> Result<Object<'env>> {
        let id = self.id;
        let job = move |studio: &mut Studio| Ok(studio.open(id)?.0.metadata());
        promise(env, &self.worker, job, |json| json)
    }

    /// Free the layout now rather than when the wrapper is collected.
    #[napi]
    pub fn dispose(&self) {
        let id = self.id;
        let job = move |studio: &mut Studio| {
            studio.discard(id);
            Ok(())
        };
        self.worker.run(job, |_| ());
    }
}

impl Drop for NativeDocument {
    fn drop(&mut self) {
        self.dispose();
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

/// Pixels, and the fraction that is a percentage, of a CSS length.
#[napi]
pub fn parse_length(source: String) -> Result<Vec<f64>> {
    let Length { px, percent } = Length::parse(&source).map_err(fail)?;
    Ok(vec![px.into(), percent.into()])
}

#[napi]
pub struct NativeImage {
    image: Option<Graphic>,
    #[napi(readonly)]
    pub width: i32,
    #[napi(readonly)]
    pub height: i32,
}

#[napi]
impl NativeImage {
    fn wrap(image: Graphic) -> Self {
        let (width, height) = image.size();
        Self {
            width,
            height,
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
pub fn decode_svg(markup: String) -> Result<NativeImage> {
    images::decode_svg(&markup)
        .map(NativeImage::wrap)
        .map_err(fail)
}

#[napi]
pub struct NativePicture(Option<Drawing>);

#[napi]
impl NativePicture {
    #[napi]
    pub fn dispose(&mut self) {
        self.0 = None;
    }

    fn page(&self, width: f64, height: f64) -> Result<Page> {
        Ok(Page {
            drawing: self.0.clone().ok_or_else(deleted)?,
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
            job: Export::Image(
                Format::parse(&format).map_err(fail)?,
                quality,
                density as f32,
            ),
        }))
    }
}

pub struct ExportTask {
    pages: Vec<Page>,
    job: Export,
}

enum Export {
    /// Format, quality and density.
    Image(Format, u32, f32),
    /// All pages, with these options.
    Pdf(String),
}

impl Task for ExportTask {
    type Output = Vec<u8>;
    type JsValue = Uint8Array;

    fn compute(&mut self) -> Result<Self::Output> {
        match &self.job {
            Export::Image(format, quality, density) => {
                export::export(&self.pages[0], *format, *quality, *density)
            }
            Export::Pdf(options) => to_pdf(&self.pages, options),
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

/// One page per picture. `sizes` holds width and height pairs, and `options` is
/// JSON, described at `PdfOptions` in `src/engine/types.ts`.
#[napi]
pub fn pictures_to_pdf(
    pictures: Vec<ClassInstance<'_, NativePicture>>,
    sizes: Vec<f64>,
    options: Option<String>,
) -> Result<Uint8Array> {
    let options = options.unwrap_or_default();
    to_pdf(&collect_pages(pictures, &sizes)?, &options)
        .map(Into::into)
        .map_err(fail)
}

#[napi(ts_return_type = "Promise<Uint8Array>")]
pub fn pictures_to_pdf_async(
    pictures: Vec<ClassInstance<'_, NativePicture>>,
    sizes: Vec<f64>,
    options: Option<String>,
) -> Result<AsyncTask<ExportTask>> {
    Ok(AsyncTask::new(ExportTask {
        pages: collect_pages(pictures, &sizes)?,
        job: Export::Pdf(options.unwrap_or_default()),
    }))
}

/// One picture with all of these, the first at the bottom.
#[napi]
pub fn stack(
    pictures: Vec<ClassInstance<'_, NativePicture>>,
    width: f64,
    height: f64,
) -> Result<NativePicture> {
    let drawings: Vec<_> = pictures
        .iter()
        .map(|p| p.0.as_ref().ok_or_else(deleted))
        .collect::<Result<_>>()?;
    paint::stack(&drawings, width as f32, height as f32)
        .map(|picture| NativePicture(Some(picture)))
        .map_err(fail)
}
