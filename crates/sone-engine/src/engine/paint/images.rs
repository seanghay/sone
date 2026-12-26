//! Decoding images.
use skia_safe::{images, resources::LocalResourceProvider, surfaces, svg::Dom, Data, Image};

use crate::engine::{text::fonts::no_fonts, Result};

/// Upper bound for the sides of a rasterized SVG.
///
/// An SVG declares its own size, whatever its length: 100 bytes can claim
/// 60000x60000, which would take 14 GB. An untrusted one must not be able to use
/// up memory, so the longest side is capped and the other scaled to match. 8192
/// is a common GPU texture limit and far beyond any realistic layout.
const MAX_SVG_SIDE: f32 = 8192.;

/// The size CSS gives replaced elements that have none.
const DEFAULT_SVG_SIZE: (f32, f32) = (300., 150.);

pub fn decode(bytes: &[u8]) -> Option<Image> {
    let image = images::deferred_from_encoded_data(Data::new_copy(bytes), None)?;
    // Decode once up front; a deferred image would decode again on each draw.
    image.make_raster_image(None, None)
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

/// Draw an SVG at its own size, which keeps it crisp at 1x.
pub fn rasterize_svg(markup: &str) -> Result<Image> {
    // This provider resolves inline base64 only. An SVG can be untrusted, so it
    // must never read files or fetch URLs.
    let provider = LocalResourceProvider::new(no_fonts());
    let mut dom = Dom::from_str(markup, provider).map_err(|_| "Failed to parse SVG document.")?;
    let (width, height) = svg_size(&dom);
    let mut surface = surfaces::raster_n32_premul((width.ceil() as i32, height.ceil() as i32))
        .ok_or_else(|| format!("Failed to allocate a {width}x{height} SVG surface."))?;
    dom.set_container_size((width, height));
    dom.render(surface.canvas());
    Ok(surface.image_snapshot())
}
