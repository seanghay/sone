//! Encoding a recorded picture. Everything here is `Send`, so it can run on the
//! libuv thread pool without blocking the event loop.
use skia_safe::{
    images, pdf, surfaces, svg, AlphaType, ColorSpace, ColorType, Data, EncodedImageFormat,
    ImageInfo, Picture, Rect,
};

use crate::engine::Result;

#[derive(Clone, Copy, PartialEq)]
pub enum Format {
    Png,
    Jpeg,
    Webp,
    Raw,
    Pdf,
    Svg,
}

impl Format {
    pub fn parse(name: &str) -> Result<Self> {
        Ok(match name {
            "png" => Self::Png,
            "jpg" | "jpeg" => Self::Jpeg,
            "webp" => Self::Webp,
            "raw" => Self::Raw,
            "pdf" => Self::Pdf,
            "svg" => Self::Svg,
            other => return Err(format!("Unknown output format {other:?}.")),
        })
    }
}

/// A picture and its logical size.
pub struct Page {
    pub picture: Picture,
    pub width: f32,
    pub height: f32,
}

pub fn export(page: &Page, format: Format, quality: u32, density: f32) -> Result<Vec<u8>> {
    match format {
        Format::Pdf => return to_pdf(std::slice::from_ref(page)),
        Format::Svg => {
            let bounds = Rect::from_wh(page.width, page.height);
            let canvas = svg::Canvas::new(bounds, None);
            canvas.draw_picture(&page.picture, None, None);
            return Ok(canvas.end().as_bytes().to_vec());
        }
        _ => {}
    }

    let width = (page.width as f64 * density as f64).ceil().max(1.) as i32;
    let height = (page.height as f64 * density as f64).ceil().max(1.) as i32;
    let too_big = || format!("Failed to allocate a {width}x{height} surface.");
    let info = |alpha| {
        ImageInfo::new(
            (width, height),
            ColorType::RGBA8888,
            alpha,
            ColorSpace::new_srgb(),
        )
    };
    let stride = (width as usize).checked_mul(4).ok_or_else(too_big)?;
    let size = stride.checked_mul(height as usize).ok_or_else(too_big)?;
    let mut pixels: Vec<u8> = Vec::new();
    pixels.try_reserve_exact(size).map_err(|_| too_big())?;
    pixels.resize(size, 0);

    let premul = info(AlphaType::Premul);
    {
        let mut surface =
            surfaces::wrap_pixels(&premul, &mut pixels, stride, None).ok_or_else(too_big)?;
        let canvas = surface.canvas();
        canvas.scale((density, density));
        canvas.draw_picture(&page.picture, None, None);

        if matches!(format, Format::Png | Format::Raw) {
            drop(surface);
        } else {
            drop(surface);
            // SAFETY: `pixels` outlives `image`, which is dropped in this scope.
            let data = unsafe { Data::new_bytes(&pixels) };
            let image = images::raster_from_data(&premul, data, stride).ok_or_else(too_big)?;
            let (kind, name) = if format == Format::Webp {
                (EncodedImageFormat::WEBP, "webp")
            } else {
                (EncodedImageFormat::JPEG, "jpg")
            };
            return image
                .encode(None, kind, quality)
                .map(|data| data.as_bytes().to_vec())
                .ok_or_else(|| format!("Failed to encode {name}."));
        }
    }

    // Premultiplied and straight alpha are the same bytes when every pixel is
    // opaque, which is the usual case for documents.
    if pixels.chunks_exact(4).any(|p| p[3] != 255) {
        let mut straight = vec![0u8; size];
        // SAFETY: as above.
        let data = unsafe { Data::new_bytes(&pixels) };
        let image = images::raster_from_data(&premul, data, stride).ok_or_else(too_big)?;
        let ok = image.read_pixels(
            &info(AlphaType::Unpremul),
            &mut straight,
            stride,
            (0, 0),
            skia_safe::image::CachingHint::Disallow,
        );
        if !ok {
            return Err("Failed to read raw pixels.".into());
        }
        drop(image);
        pixels = straight;
    }

    if format == Format::Raw {
        return Ok(pixels);
    }
    encode_png(&pixels, width as u32, height as u32)
}

fn encode_png(pixels: &[u8], width: u32, height: u32) -> Result<Vec<u8>> {
    let mut out = Vec::with_capacity(pixels.len() / 8);
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Balanced);
    encoder.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
    encoder
        .write_header()
        .and_then(|mut writer| {
            writer.write_image_data(pixels)?;
            writer.finish()
        })
        .map_err(|error| format!("Failed to encode png: {error}"))?;
    Ok(out)
}

pub fn to_pdf(pages: &[Page]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut document = pdf::new_document(&mut out, None);
    for page in pages {
        let mut open = document.begin_page((page.width, page.height), None);
        open.canvas().draw_picture(&page.picture, None, None);
        document = open.end_page();
    }
    document.close();
    Ok(out)
}
