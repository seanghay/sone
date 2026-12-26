//! What Skia's SVG writer cannot do.
//!
//! It leaves out everything drawn through a layer: opacity, blend modes, masks,
//! filters and shadows. So for SVG a document is recorded once more, with marks
//! in place of the layers, and [`finish`] turns those into elements.
//!
//! A mark is an annotation, which the writer copies as it is, followed by a
//! rectangle that shows up where the element belongs. The annotation alone would
//! not do, as it ignores clips and so can end up in the wrong place.
use skia_safe::{
    images, images::BitDepth, surfaces, Canvas, Data, FilterMode, ImageInfo, Matrix, MipmapMode,
    Paint, Path, PictureRecorder, Rect, SamplingOptions, TileMode,
};

use super::{fill, stroke, Painter, BLACK};
use crate::error::Result;

/// A miter limit nobody would choose, which tells marks from other rectangles.
const MITER: f32 = 7.296_131;
const RECTANGLE: &str = "stroke-miterlimit=\"7.296";
const ANNOTATION: &str = "<a xlink:href=\"sone:";

/// Pixels per unit where something has to become an image.
const DENSITY: f32 = 2.;
const MAX_SIDE: f32 = 4096.;
/// Skia does not repeat an image with a single row or column in SVG.
const MIN_SIDE: f32 = 2.;

/// The elements a mark can stand for.
pub enum Mark<'a> {
    /// A `<g>` with these attributes.
    Open(&'a str),
    Close,
    /// A `<g>` that goes through a filter with these attributes and content.
    Filter(&'a str, &'a str),
    /// What is up to `EndMask` is a mask with these attributes.
    Mask(&'a str),
    EndMask,
    /// A `<g>` that goes through the last mask.
    Masked,
    /// Gradients and patterns up to `EndPaint` have these attributes too, which
    /// Skia leaves out.
    Paint(&'a str),
    EndPaint,
}

impl Mark<'_> {
    fn write(&self) -> String {
        match self {
            Self::Open(attributes) => format!("g\n{attributes}"),
            Self::Close => "/g".into(),
            Self::Filter(attributes, content) => format!("filter\n{attributes}\n{content}"),
            Self::Mask(attributes) => format!("mask\n{attributes}"),
            Self::EndMask => "/mask".into(),
            Self::Masked => "masked".into(),
            Self::Paint(attributes) => format!("paint\n{attributes}"),
            Self::EndPaint => "paint\n".into(),
        }
    }
}

/// Put a mark on a canvas. `index` counts them.
fn put(canvas: &Canvas, mark: &Mark, index: u32) {
    // Nothing is drawn outside the clip, and that goes for marks too.
    let Some(bounds) = canvas.device_clip_bounds() else {
        return;
    };
    let index = index & 0xffff;
    let hex: String = mark.write().bytes().map(|b| format!("{b:02x}")).collect();
    let data = Data::new_copy(format!("sone:{index:04x}:{hex}\0").as_bytes());
    // All of the clip, as Skia leaves out what it finds to be outside, and it may
    // know the clip better by then.
    let area = Rect::from(bounds);
    canvas.save();
    canvas.reset_matrix();
    canvas.annotate_rect_with_url(area, &data);
    let mut paint = stroke(BLACK, 1.);
    // No name or short form fits this, so it is always written in full.
    paint.set_argb(255, 0x5a, (index >> 8) as u8, index as u8);
    paint.set_stroke_miter(MITER);
    canvas.draw_rect(area, &paint);
    canvas.restore();
}

/// Add attributes to every gradient and pattern.
fn painted(svg: &str, attributes: &str) -> String {
    if attributes.is_empty() {
        return svg.into();
    }
    ["<linearGradient ", "<radialGradient ", "<pattern "]
        .iter()
        .fold(svg.to_string(), |svg, element| {
            svg.replace(element, &format!("{element}{attributes} "))
        })
}

/// Turn marks into elements.
pub fn finish(svg: &str) -> String {
    let mut out = String::with_capacity(svg.len());
    let mut rest = svg;
    let mut last = (String::new(), String::new());
    let mut open: Vec<usize> = Vec::new();
    let (mut count, mut mask) = (0, 0);
    let mut paint = String::new();
    loop {
        let annotation = rest.find(ANNOTATION);
        // The attribute is in the middle of the element.
        let rectangle = rest
            .find(RECTANGLE)
            .and_then(|at| rest[..at].rfind("<rect "));
        match (annotation, rectangle) {
            (Some(at), rectangle) if rectangle.is_none_or(|r| at < r) => {
                out.push_str(&painted(rest[..at].trim_end(), &paint));
                let value = &rest[at + ANNOTATION.len()..];
                let value = &value[..value.find('"').unwrap_or(0)];
                let (index, hex) = value.split_once(':').unwrap_or_default();
                last = (index.to_ascii_uppercase(), decode(hex));
                let end = rest[at..].find("</a>").map_or(rest.len(), |e| at + e + 4);
                rest = &rest[end..];
            }
            (_, Some(at)) => {
                out.push_str(&painted(&rest[..at], &paint));
                let end = rest[at..].find("/>").map_or(rest.len(), |e| at + e + 2);
                let element = &rest[at..end];
                rest = &rest[end..];
                let index = element
                    .split_once("stroke=\"#5A")
                    .and_then(|(_, color)| color.get(..4));
                if index != Some(last.0.as_str()) {
                    continue;
                }
                let mut parts = last.1.splitn(3, '\n');
                let name = parts.next().unwrap_or("");
                let attributes = parts.next().unwrap_or("");
                let content = parts.next().unwrap_or("");
                match name {
                    "g" => out.push_str(&format!("<g {attributes}>")),
                    "/g" => out.push_str("</g>"),
                    "filter" => {
                        count += 1;
                        out.push_str(&format!(
                            "<filter id=\"sone_{count}\" {attributes}>{content}</filter>\
                             <g filter=\"url(#sone_{count})\">"
                        ));
                    }
                    "mask" => {
                        count += 1;
                        open.push(count);
                        out.push_str(&format!("<mask id=\"sone_{count}\" {attributes}>"));
                    }
                    "paint" => paint = attributes.into(),
                    "/mask" => {
                        mask = open.pop().unwrap_or(0);
                        out.push_str("</mask>");
                    }
                    _ => out.push_str(&format!("<g mask=\"url(#sone_{mask})\">")),
                }
            }
            _ => break,
        }
    }
    out.push_str(rest);
    ordered(out)
}

/// Skia writes the inner radius of a gradient as the outer one and the other way
/// around. Sone's gradients always go outwards.
fn ordered(svg: String) -> String {
    const ELEMENT: &str = "<radialGradient ";
    let mut out = String::with_capacity(svg.len());
    let mut parts = svg.split(ELEMENT);
    out.push_str(parts.next().unwrap_or_default());
    for part in parts {
        out.push_str(ELEMENT);
        let (tag, rest) = part.split_at(part.find('>').unwrap_or(0));
        let value = |name: &str| {
            let at = tag.find(name)? + name.len();
            Some(&tag[at..at + tag[at..].find('"')?])
        };
        let radii = (value(" fr=\""), value(" r=\""));
        let number = |text: &str| text.parse::<f32>().ok();
        match radii {
            (Some(inner), Some(outer)) if number(inner) > number(outer) => {
                let swapped = tag
                    .replace(&format!(" fr=\"{inner}\""), &format!(" fr=\"{outer}\""))
                    .replace(&format!(" r=\"{outer}\""), &format!(" r=\"{inner}\""));
                out.push_str(&swapped);
            }
            _ => out.push_str(tag),
        }
        out.push_str(rest);
    }
    out
}

fn decode(hex: &str) -> String {
    let bytes = hex.as_bytes().chunks_exact(2);
    let bytes = bytes.filter_map(|pair| {
        let pair = std::str::from_utf8(pair).ok()?;
        u8::from_str_radix(pair, 16).ok()
    });
    String::from_utf8(bytes.collect()).unwrap_or_default()
}

impl Painter<'_> {
    pub fn mark(&mut self, mark: Mark) {
        put(self.canvas, &mark, self.marks);
        self.marks = self.marks.wrapping_add(1);
    }

    /// Draw something with a brush.
    pub fn brushed(
        &mut self,
        brush: &Brush,
        draw: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        if !self.svg || brush.attributes.is_empty() {
            return draw(self);
        }
        self.mark(Mark::Paint(&brush.attributes));
        let result = draw(self);
        self.mark(Mark::EndPaint);
        result
    }

    pub fn fill_rect(&mut self, area: Rect, brush: &Brush) -> Result<()> {
        self.brushed(brush, |p| {
            if p.svg && !brush.attributes.is_empty() {
                // Skia moves the origin of patterns in rectangles, but not in paths.
                p.canvas.draw_path(&Path::rect(area, None), &brush.paint);
            } else {
                p.canvas.draw_rect(area, &brush.paint);
            }
            Ok(())
        })
    }

    /// Everything the node can be seen in, in the units of the page.
    fn extent(&self) -> String {
        let area = self.canvas.device_clip_bounds().unwrap_or_default();
        format!(
            "x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"",
            area.left,
            area.top,
            area.width(),
            area.height()
        )
    }

    /// Draw through an SVG filter made of these elements.
    pub fn filtered(
        &mut self,
        elements: &str,
        draw: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        let attributes = format!(
            "filterUnits=\"userSpaceOnUse\" {} color-interpolation-filters=\"sRGB\"",
            self.extent()
        );
        self.mark(Mark::Filter(&attributes, elements));
        let result = self.scoped(draw);
        self.mark(Mark::Close);
        result
    }

    /// Draw with a blur, for shadows. The sigma is in the units of the node.
    pub fn blurred(
        &mut self,
        sigma: f32,
        draw: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        if sigma <= 0. {
            return self.scoped(draw);
        }
        let elements = blur(sigma, &self.canvas.local_to_device_as_3x3());
        self.filtered(&elements, draw)
    }

    /// Draw `content` where `mask` is opaque, or bright.
    pub fn masked(
        &mut self,
        luminance: bool,
        mask: impl FnOnce(&mut Self) -> Result<()>,
        content: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        let kind = if luminance { "luminance" } else { "alpha" };
        let attributes = format!(
            "maskUnits=\"userSpaceOnUse\" {} style=\"mask-type:{kind}\"",
            self.extent()
        );
        self.mark(Mark::Mask(&attributes));
        let result = self.scoped(mask);
        self.mark(Mark::EndMask);
        self.mark(Mark::Masked);
        let result = result.and_then(|()| self.scoped(content));
        self.mark(Mark::Close);
        result
    }
}

/// How much a matrix enlarges lengths across and down.
pub fn scales(matrix: &Matrix) -> (f32, f32) {
    (
        matrix.scale_x().hypot(matrix.skew_y()),
        matrix.scale_y().hypot(matrix.skew_x()),
    )
}

pub fn blur(sigma: f32, matrix: &Matrix) -> String {
    let (x, y) = scales(matrix);
    let (x, y) = (sigma * x, sigma * y);
    format!("<feGaussianBlur stdDeviation=\"{x} {y}\"/>")
}

/// A paint, and what SVG needs to know that Skia does not tell it.
pub struct Brush {
    pub paint: Paint,
    attributes: String,
}

impl Brush {
    pub fn new(paint: Paint) -> Self {
        Self {
            paint,
            attributes: String::new(),
        }
    }

    pub fn repeating(paint: Paint) -> Self {
        Self {
            paint,
            attributes: "spreadMethod=\"repeat\"".into(),
        }
    }
}

/// The same paint over `area`, as an image. For shaders that only work with
/// pixels. The image is only drawn if it is used.
pub fn pixels(paint: &Paint, area: Rect) -> Option<Brush> {
    let density = DENSITY.min(MAX_SIDE / area.width().max(area.height()));
    let size = (
        (area.width() * density).ceil().max(MIN_SIDE),
        (area.height() * density).ceil().max(MIN_SIDE),
    );
    let mut recorder = PictureRecorder::new();
    let canvas = recorder.begin_recording(Rect::from_wh(size.0, size.1), false);
    // The image has whole pixels, so it can be a bit denser than asked for.
    let scale = (size.0 / area.width(), size.1 / area.height());
    canvas.scale(scale);
    canvas.translate((-area.left, -area.top));
    canvas.draw_paint(paint);
    let picture = recorder.finish_recording_as_picture(None)?;
    let image = images::deferred_from_picture(
        picture,
        (size.0 as i32, size.1 as i32),
        None,
        None,
        BitDepth::U8,
        skia_safe::ColorSpace::new_srgb(),
        None,
    )?;
    // Skia would give a pattern that does not repeat the size of the page.
    tiled(&image, area)
}

/// Repeat an image, with one copy of it on `tile`.
pub fn tiled(image: &skia_safe::Image, tile: Rect) -> Option<Brush> {
    let mut place = Matrix::translate((tile.left, tile.top));
    place.pre_scale(
        (
            tile.width() / image.width() as f32,
            tile.height() / image.height() as f32,
        ),
        None,
    );
    let sampling = SamplingOptions::new(FilterMode::Linear, MipmapMode::Linear);
    let mut paint = fill(BLACK);
    let repeat = (TileMode::Repeat, TileMode::Repeat);
    paint.set_shader(image.to_shader(repeat, sampling, &place)?);
    Some(Brush {
        paint,
        attributes: format!(
            "patternTransform=\"matrix({} 0 0 {} {} {})\"",
            place.scale_x(),
            place.scale_y(),
            place.translate_x(),
            place.translate_y()
        ),
    })
}

/// Draw into an image of `area`, `density` pixels to the unit.
pub fn image(
    area: Rect,
    density: f32,
    draw: impl FnOnce(&Canvas) -> Result<()>,
) -> Result<Option<skia_safe::Image>> {
    let side = |length: f32| (length * density).ceil().clamp(MIN_SIDE, MAX_SIDE);
    let size = (side(area.width()), side(area.height()));
    let info = ImageInfo::new_n32_premul(
        (size.0 as i32, size.1 as i32),
        skia_safe::ColorSpace::new_srgb(),
    );
    let Some(mut surface) = surfaces::raster(&info, None, None) else {
        return Ok(None);
    };
    let canvas = surface.canvas();
    canvas.scale((size.0 / area.width(), size.1 / area.height()));
    canvas.translate((-area.left, -area.top));
    draw(canvas)?;
    Ok(Some(surface.image_snapshot()))
}

#[cfg(test)]
mod tests {
    use skia_safe::{svg, ClipOp};

    use super::*;

    #[test]
    fn marks_become_elements_inside_clips() {
        let canvas = svg::Canvas::new(Rect::from_wh(100., 100.), None);
        let dot = |canvas: &Canvas| {
            canvas.draw_circle((20., 20.), 5., &fill(BLACK));
        };
        canvas.save();
        canvas.clip_rect(Rect::from_wh(50., 50.), ClipOp::Intersect, true);
        dot(&canvas);
        canvas.restore();
        canvas.translate((3., 4.));
        put(&canvas, &Mark::Open("opacity=\"0.5\""), 0);
        canvas.save();
        canvas.clip_rect(Rect::from_wh(40., 40.), ClipOp::Intersect, true);
        dot(&canvas);
        canvas.restore();
        put(&canvas, &Mark::Filter("x=\"0\"", "<feOffset/>"), 300);
        put(&canvas, &Mark::Close, 301);
        put(&canvas, &Mark::Close, 2);
        dot(&canvas);
        let svg = finish(&String::from_utf8_lossy(canvas.end().as_bytes()));

        let names: Vec<_> = svg
            .split('<')
            .skip(2)
            .map(|part| part.split(['>', ' ', '\n']).next().unwrap())
            .filter(|name| !name.contains("clipPath") && *name != "rect")
            .collect();
        assert_eq!(
            names,
            [
                "svg",
                "g",
                "ellipse",
                "/g",
                "g",
                "g",
                "ellipse",
                "/g",
                "filter",
                "feOffset/",
                "/filter",
                "g",
                "/g",
                "/g",
                "ellipse",
                "/svg"
            ],
            "{svg}"
        );
        assert!(svg.contains("<g opacity=\"0.5\">"), "{svg}");
        assert!(!svg.contains("sone:"), "{svg}");
        assert!(!svg.contains("miterlimit"), "{svg}");
    }

    #[test]
    fn gradients_go_outwards() {
        let svg = "<a/><radialGradient id=\"a\" fr=\"9\" cx=\"1\" r=\"2.5\"><stop/>\
                   <radialGradient fr=\"0\" r=\"4\">";
        let expected = "<a/><radialGradient id=\"a\" fr=\"2.5\" cx=\"1\" r=\"9\"><stop/>\
                        <radialGradient fr=\"0\" r=\"4\">";
        assert_eq!(finish(svg), expected);
    }

    #[test]
    fn svg_without_marks_is_left_alone() {
        let svg = "<svg><a xlink:href=\"https://example.com\"><rect/></a></svg>";
        assert_eq!(finish(svg), svg);
    }
}
