//! Decoding images.
use std::sync::{Arc, OnceLock};

use skia_safe::{
    images, resources::LocalResourceProvider, surfaces, svg::Dom, ClipOp, Data, Image, Picture,
    Rect,
};

use super::{guard, record};
use crate::{error::Result, text::fonts::no_fonts};

/// Upper bound for the sides of an SVG.
///
/// An SVG declares its own size, whatever its length: 100 bytes can claim
/// 60000x60000, which would take 14 GB. An untrusted one must not be able to use
/// up memory, so the longest side is capped and the other scaled to match. 8192
/// is a common GPU texture limit and far beyond any realistic layout.
const MAX_SVG_SIDE: f32 = 8192.;

/// An SVG with more than this is drawn as pixels, which are made only once. A
/// larger number of shapes would slow down every export.
pub const MAX_SHAPES: usize = 10_000;
const MAX_BYTES: usize = 16 << 20;

/// The size CSS gives replaced elements that have none.
const DEFAULT_SVG_SIZE: (f32, f32) = (300., 150.);

pub fn decode(bytes: &[u8]) -> Option<Graphic> {
    let image = images::deferred_from_encoded_data(Data::new_copy(bytes), None)?;
    // Decode once up front; a deferred image would decode again on each draw.
    image.make_raster_image(None, None).map(Graphic::Pixels)
}

/// The size to draw an SVG at: its own, else its view box's, within bounds.
fn svg_size(dom: &Dom) -> (f32, f32) {
    let root = dom.root();
    let usable = |(width, height): (f32, f32)| {
        let ok = |side: f32| side.is_finite() && side > 0.;
        (ok(width) && ok(height)).then_some((width, height))
    };
    let declared = root.intrinsic_size();
    let (width, height) = usable((declared.width, declared.height))
        .or_else(|| usable(root.view_box().map(|b| (b.width(), b.height()))?))
        .unwrap_or(DEFAULT_SVG_SIZE);
    let scale = (MAX_SVG_SIDE / width.max(height)).min(1.);
    (width * scale, height * scale)
}

/// Parse an SVG.
pub fn decode_svg(markup: &str) -> Result<Graphic> {
    guard::check(markup)?;
    // This provider resolves inline base64 only. An SVG can be untrusted, so it
    // must never read files or fetch URLs.
    let provider = LocalResourceProvider::new(no_fonts());
    let mut dom = Dom::from_str(markup, provider).map_err(|_| "Failed to parse SVG document.")?;
    let (width, height) = svg_size(&dom);
    let area = Rect::from_wh(width.ceil(), height.ceil());
    dom.set_container_size((width, height));
    let picture = record(area, |canvas| {
        canvas.clip_rect(area, ClipOp::Intersect, true);
        dom.render(canvas);
        Ok(())
    })?;
    let shapes = picture.approximate_op_count_nested(true);
    let is_light = shapes <= MAX_SHAPES && picture.approximate_bytes_used() <= MAX_BYTES;
    Ok(Graphic::Svg(Arc::new(Svg {
        size: (area.width() as i32, area.height() as i32),
        picture,
        shapes: is_light.then_some(shapes),
        pixels: OnceLock::new(),
    })))
}

/// A decoded image.
#[derive(Clone)]
pub enum Graphic {
    Pixels(Image),
    Svg(Arc<Svg>),
}

pub struct Svg {
    size: (i32, i32),
    picture: Picture,
    /// How many shapes it has, unless that is too many to draw again each time.
    shapes: Option<usize>,
    pixels: OnceLock<Image>,
}

impl Graphic {
    pub fn size(&self) -> (i32, i32) {
        match self {
            Self::Pixels(image) => (image.width(), image.height()),
            Self::Svg(svg) => svg.size,
        }
    }

    /// The image at its own size.
    pub fn pixels(&self) -> Result<Image> {
        let svg = match self {
            Self::Pixels(image) => return Ok(image.clone()),
            Self::Svg(svg) => svg,
        };
        if let Some(image) = svg.pixels.get() {
            return Ok(image.clone());
        }
        let (width, height) = svg.size;
        let mut surface = surfaces::raster_n32_premul(svg.size)
            .ok_or_else(|| format!("Failed to allocate a {width}x{height} SVG surface."))?;
        surface.canvas().draw_picture(&svg.picture, None, None);
        Ok(svg.pixels.get_or_init(|| surface.image_snapshot()).clone())
    }

    /// The shapes of an SVG that has no more than `limit`.
    pub fn shapes(&self, limit: usize) -> Option<&Picture> {
        match self {
            Self::Svg(svg) if svg.shapes? <= limit => Some(&svg.picture),
            _ => None,
        }
    }
}
