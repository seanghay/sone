//! Encoding a recorded picture. Everything here is `Send`, so it can run on the
//! libuv thread pool without blocking the event loop.
use skia_safe::{
    images, pdf, surfaces, AlphaType, ColorSpace, ColorType, Data, EncodedImageFormat, ImageInfo,
    Rect,
};

use super::{svg, Drawing};
use crate::error::Result;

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

/// A drawing and its logical size.
pub struct Page {
    pub drawing: Drawing,
    pub width: f32,
    pub height: f32,
}

pub fn export(page: &Page, format: Format, quality: u32, density: f32) -> Result<Vec<u8>> {
    match format {
        Format::Pdf => return to_pdf(std::slice::from_ref(page)),
        Format::Svg => {
            let bounds = Rect::from_wh(page.width, page.height);
            let canvas = skia_safe::svg::Canvas::new(bounds, None);
            canvas.draw_picture(page.drawing.version(true), None, None);
            let data = canvas.end();
            return Ok(match page.drawing.svg {
                Some(_) => svg::finish(&String::from_utf8_lossy(data.as_bytes())).into_bytes(),
                None => data.as_bytes().to_vec(),
            });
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
        canvas.draw_picture(&page.drawing.picture, None, None);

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
    let opaque = pixels.chunks_exact(4).all(|p| p[3] == 255);
    if !opaque {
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
    encode_png(&pixels, width as u32, height as u32, opaque)
}

/// Images with few colours, as most documents are, become much smaller and
/// faster to encode as indexes into a palette. Returns `None` past 256 colours.
fn palette(pixels: &[u8]) -> Option<(Vec<[u8; 4]>, Vec<u8>)> {
    const SLOTS: usize = 1024;
    let mut slots = [None::<([u8; 4], u8)>; SLOTS];
    let mut colors: Vec<[u8; 4]> = Vec::new();
    let mut indexes = Vec::with_capacity(pixels.len() / 4);
    let mut last = None::<([u8; 4], u8)>;
    for pixel in pixels.as_chunks::<4>().0 {
        if let Some((_, index)) = last.filter(|(color, _)| color == pixel) {
            indexes.push(index);
            continue;
        }
        let hash = u32::from_le_bytes(*pixel).wrapping_mul(0x9e37_79b1);
        let mut slot = hash as usize >> 22;
        let index = loop {
            match slots[slot] {
                Some((color, index)) if color == *pixel => break index,
                Some(_) => slot = (slot + 1) % SLOTS,
                None => {
                    let index = u8::try_from(colors.len()).ok()?;
                    colors.push(*pixel);
                    slots[slot] = Some((*pixel, index));
                    break index;
                }
            }
        };
        indexes.push(index);
        last = Some((*pixel, index));
    }
    Some((colors, indexes))
}

/// Without a loss: every encoding decodes to the same pixels.
fn encode_png(pixels: &[u8], width: u32, height: u32, opaque: bool) -> Result<Vec<u8>> {
    let mut out = Vec::with_capacity(pixels.len() / 16);
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Balanced);
    encoder.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
    let data: Vec<u8>;
    let data = if let Some((colors, indexes)) = palette(pixels) {
        encoder.set_color(png::ColorType::Indexed);
        // Differences between indexes mean nothing.
        encoder.set_filter(png::Filter::NoFilter);
        encoder.set_palette(
            colors
                .iter()
                .flat_map(|c| [c[0], c[1], c[2]])
                .collect::<Vec<_>>(),
        );
        if !opaque {
            encoder.set_trns(colors.iter().map(|c| c[3]).collect::<Vec<_>>());
        }
        data = indexes;
        &data
    } else if opaque {
        encoder.set_color(png::ColorType::Rgb);
        let mut rgb = vec![0; pixels.len() / 4 * 3];
        for (to, from) in rgb.chunks_exact_mut(3).zip(pixels.chunks_exact(4)) {
            to.copy_from_slice(&from[..3]);
        }
        data = rgb;
        &data
    } else {
        encoder.set_color(png::ColorType::Rgba);
        pixels
    };
    encoder
        .write_header()
        .and_then(|mut writer| {
            writer.write_image_data(data)?;
            writer.finish()
        })
        .map_err(|error| format!("Failed to encode png: {error}"))?;
    Ok(out)
}

pub fn to_pdf(pages: &[Page]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut document = pdf::new_document(&mut out, None);
    for page in pages {
        // Skia has no pages without a size. Images are at least a pixel as well.
        let size = (page.width.max(1.), page.height.max(1.));
        let mut open = document.begin_page(size, None);
        open.canvas()
            .draw_picture(&page.drawing.picture, None, None);
        document = open.end_page();
    }
    document.close();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode(png: &[u8]) -> (png::ColorType, Vec<u8>) {
        let kind = png::Decoder::new(std::io::Cursor::new(png));
        let kind = kind.read_info().unwrap().info().color_type;
        let mut decoder = png::Decoder::new(std::io::Cursor::new(png));
        decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
        let mut reader = decoder.read_info().unwrap();
        let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
        reader.next_frame(&mut pixels).unwrap();
        (kind, pixels)
    }

    #[test]
    fn png_keeps_every_pixel() {
        use png::ColorType::{Indexed, Rgb, Rgba};
        for (colors, alpha, expected) in [
            (1, 255, Indexed),
            (256, 255, Indexed),
            (256, 9, Indexed),
            (257, 255, Rgb),
            (257, 9, Rgba),
        ] {
            let pixel = |i: u32| [(i % colors) as u8, (i % colors >> 8) as u8, 7, alpha];
            let pixels: Vec<u8> = (0..60 * 60).flat_map(pixel).collect();
            let png = encode_png(&pixels, 60, 60, alpha == 255).unwrap();
            assert_eq!(decode(&png), (expected, pixels), "{colors} {alpha}");
        }
    }
}
