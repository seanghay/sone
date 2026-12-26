//! Decoder for the drawing command stream written by `src/canvas/stream.ts`.
//!
//! JS records a whole canvas into one `Float32Array` and hands it over in a
//! single call, so drawing costs one JS/native crossing rather than one per
//! primitive. The two files must agree on opcodes and field order.
use skia_safe::{
    canvas::{SaveLayerRec, SrcRectConstraint},
    color_filters,
    gradient::{self, shaders, Gradient, Interpolation},
    image_filters,
    utils::parse_path,
    BlendMode, Canvas, ClipOp, Color4f, Image, ImageFilter, Paint, PaintCap, PaintJoin, PaintStyle,
    Path, PathBuilder, PathEffect, PathFillType, Point, Rect, Shader, TileMode,
};

use super::{record as record_picture, Drawing};
use crate::error::Result;

pub struct Reader<'a> {
    data: &'a [f32],
    at: usize,
}

const BLEND_MODES: [BlendMode; 29] = [
    BlendMode::Clear,
    BlendMode::Src,
    BlendMode::Dst,
    BlendMode::SrcOver,
    BlendMode::DstOver,
    BlendMode::SrcIn,
    BlendMode::DstIn,
    BlendMode::SrcOut,
    BlendMode::DstOut,
    BlendMode::SrcATop,
    BlendMode::DstATop,
    BlendMode::Xor,
    BlendMode::Plus,
    BlendMode::Modulate,
    BlendMode::Screen,
    BlendMode::Overlay,
    BlendMode::Darken,
    BlendMode::Lighten,
    BlendMode::ColorDodge,
    BlendMode::ColorBurn,
    BlendMode::HardLight,
    BlendMode::SoftLight,
    BlendMode::Difference,
    BlendMode::Exclusion,
    BlendMode::Multiply,
    BlendMode::Hue,
    BlendMode::Saturation,
    BlendMode::Color,
    BlendMode::Luminosity,
];

impl<'a> Reader<'a> {
    pub fn new(data: &'a [f32]) -> Self {
        Self { data, at: 0 }
    }

    fn done(&self) -> bool {
        self.at >= self.data.len()
    }

    fn take(&mut self, count: usize) -> Result<&'a [f32]> {
        let end = self.at.checked_add(count).filter(|e| *e <= self.data.len());
        let end = end.ok_or("Truncated drawing command stream.")?;
        let out = &self.data[self.at..end];
        self.at = end;
        Ok(out)
    }

    fn f(&mut self) -> Result<f32> {
        Ok(self.take(1)?[0])
    }

    fn u(&mut self) -> Result<usize> {
        Ok(self.f()? as usize)
    }

    fn rect(&mut self) -> Result<Rect> {
        let r = self.take(4)?;
        Ok(Rect::new(r[0], r[1], r[2], r[3]))
    }

    fn color(&mut self) -> Result<Color4f> {
        let c = self.take(4)?;
        Ok(Color4f::new(c[0], c[1], c[2], c[3]))
    }

    fn tile_mode(&mut self) -> Result<TileMode> {
        Ok(match self.u()? {
            0 => TileMode::Clamp,
            1 => TileMode::Repeat,
            2 => TileMode::Mirror,
            _ => TileMode::Decal,
        })
    }

    pub fn path(&mut self) -> Result<Path> {
        let fill = if self.u()? == 1 {
            PathFillType::EvenOdd
        } else {
            PathFillType::Winding
        };
        let len = self.u()?;
        let mut verbs = Reader::new(self.take(len)?);
        let mut b = PathBuilder::new();
        while !verbs.done() {
            match verbs.u()? {
                0 => {
                    let v = verbs.take(2)?;
                    b.move_to((v[0], v[1]));
                }
                1 => {
                    let v = verbs.take(2)?;
                    b.line_to((v[0], v[1]));
                }
                2 => {
                    let v = verbs.take(4)?;
                    b.quad_to((v[0], v[1]), (v[2], v[3]));
                }
                3 => {
                    let v = verbs.take(6)?;
                    b.cubic_to((v[0], v[1]), (v[2], v[3]), (v[4], v[5]));
                }
                4 => {
                    b.close();
                }
                5 => {
                    let v = verbs.take(5)?;
                    b.conic_to((v[0], v[1]), (v[2], v[3]), v[4]);
                }
                6 => {
                    let r = verbs.rect()?;
                    b.add_rect(r, None, None);
                }
                other => return Err(format!("Unknown path verb {other}.")),
            }
        }
        b.set_fill_type(fill);
        Ok(b.detach())
    }

    fn shader(&mut self) -> Result<Option<Shader>> {
        if self.u()? == 0 {
            return Ok(None);
        }
        let p = self.take(4)?;
        let mode = self.tile_mode()?;
        let n = self.u()?;
        let mut colors = Vec::with_capacity(n);
        for _ in 0..n {
            colors.push(self.color()?);
        }
        let stops = self.take(n)?;
        let colors = gradient::Colors::new(&colors, Some(stops), mode, None);
        Ok(shaders::linear_gradient(
            (Point::new(p[0], p[1]), Point::new(p[2], p[3])),
            &Gradient::new(colors, Interpolation::default()),
            None,
        ))
    }

    fn filter(&mut self) -> Result<Option<ImageFilter>> {
        Ok(match self.u()? {
            0 => None,
            1 => {
                let s = self.take(2)?;
                let mode = self.tile_mode()?;
                let input = self.filter()?;
                image_filters::blur((s[0], s[1]), mode, input, None)
            }
            tag @ (2 | 3) => {
                let v = self.take(4)?;
                let color = self.color()?;
                let input = self.filter()?;
                let (offset, sigma) = ((v[0], v[1]), (v[2], v[3]));
                if tag == 2 {
                    image_filters::drop_shadow(offset, sigma, color, None, input, None)
                } else {
                    image_filters::drop_shadow_only(offset, sigma, color, None, input, None)
                }
            }
            4 => {
                let mut m = [0f32; 20];
                m.copy_from_slice(self.take(20)?);
                let input = self.filter()?;
                image_filters::color_filter(color_filters::matrix_row_major(&m, None), input, None)
            }
            5 => match (self.filter()?, self.filter()?) {
                (Some(outer), Some(inner)) => image_filters::compose(outer, inner),
                (outer, inner) => outer.or(inner),
            },
            other => return Err(format!("Unknown image filter {other}.")),
        })
    }

    pub fn paint(&mut self) -> Result<Paint> {
        let mut paint = Paint::default();
        paint.set_style(if self.u()? == 1 {
            PaintStyle::Stroke
        } else {
            PaintStyle::Fill
        });
        paint.set_anti_alias(self.u()? == 1);
        paint.set_color4f(self.color()?, None);
        paint.set_stroke_width(self.f()?);
        paint.set_stroke_miter(self.f()?);
        paint.set_stroke_cap(match self.u()? {
            1 => PaintCap::Round,
            2 => PaintCap::Square,
            _ => PaintCap::Butt,
        });
        paint.set_stroke_join(match self.u()? {
            1 => PaintJoin::Round,
            2 => PaintJoin::Bevel,
            _ => PaintJoin::Miter,
        });
        let blend = self.u()?;
        paint.set_blend_mode(*BLEND_MODES.get(blend).ok_or("Unknown blend mode.")?);
        paint.set_shader(self.shader()?);
        paint.set_image_filter(self.filter()?);
        let dashes = self.u()?;
        if dashes > 0 {
            let intervals = self.take(dashes)?;
            let phase = self.f()?;
            paint.set_path_effect(PathEffect::dash(intervals, phase));
        }
        Ok(paint)
    }
}

/// Native objects a stream refers to by index.
pub struct Resources<'a> {
    pub images: Vec<&'a Image>,
    pub pictures: Vec<&'a Drawing>,
}

/// `svg` draws the version of each picture that is meant for SVG.
fn replay(canvas: &Canvas, data: &[f32], res: &Resources, svg: bool) -> Result<()> {
    let mut r = Reader::new(data);
    while !r.done() {
        match r.u()? {
            0 => {
                canvas.save();
            }
            1 => {
                canvas.restore();
            }
            2 => {
                canvas.restore_to_count(r.u()?);
            }
            3 => {
                let v = r.take(2)?;
                canvas.translate((v[0], v[1]));
            }
            4 => {
                let v = r.take(2)?;
                canvas.scale((v[0], v[1]));
            }
            5 => {
                let v = r.take(3)?;
                canvas.rotate(v[0], Some(Point::new(v[1], v[2])));
            }
            6 => {
                let rect = r.rect()?;
                canvas.clip_rect(rect, ClipOp::Intersect, r.u()? == 1);
            }
            7 => {
                let path = r.path()?;
                canvas.clip_path(&path, ClipOp::Intersect, r.u()? == 1);
            }
            8 => {
                let paint = r.paint()?;
                canvas.save_layer(&SaveLayerRec::default().paint(&paint));
            }
            9 => {
                let rect = r.rect()?;
                canvas.draw_rect(rect, &r.paint()?);
            }
            10 => {
                let path = r.path()?;
                canvas.draw_path(&path, &r.paint()?);
            }
            11 => {
                let v = r.take(4)?;
                canvas.draw_line((v[0], v[1]), (v[2], v[3]), &r.paint()?);
            }
            12 => {
                let index = r.u()?;
                let image = res.images.get(index).ok_or("Missing image.")?;
                let (src, dst) = (r.rect()?, r.rect()?);
                let paint = r.paint()?;
                canvas.draw_image_rect(image, Some((&src, SrcRectConstraint::Strict)), dst, &paint);
            }
            14 => {
                canvas.clear(r.color()?);
            }
            15 => {
                let index = r.u()?;
                let picture = res.pictures.get(index).ok_or("Missing picture.")?;
                canvas.draw_picture(picture.version(svg), None, None);
            }
            other => return Err(format!("Unknown drawing command {other}.")),
        }
    }
    Ok(())
}

/// Flatten a path into the verb encoding `Reader::path` reads.
pub fn encode_path(path: &Path) -> Vec<f32> {
    use skia_safe::PathVerb;
    let points = path.points();
    let conics = path.conic_weights();
    let (mut p, mut c) = (0, 0);
    let mut out = Vec::with_capacity(points.len() * 3);
    let mut push = |tag: f32, count: usize, out: &mut Vec<f32>| {
        out.push(tag);
        for point in &points[p..p + count] {
            out.extend([point.x, point.y]);
        }
        p += count;
    };
    for verb in path.verbs() {
        match verb {
            PathVerb::Move => push(0., 1, &mut out),
            PathVerb::Line => push(1., 1, &mut out),
            PathVerb::Quad => push(2., 2, &mut out),
            PathVerb::Cubic => push(3., 3, &mut out),
            PathVerb::Conic => {
                push(5., 2, &mut out);
                out.push(conics[c]);
                c += 1;
            }
            PathVerb::Close => out.push(4.),
        }
    }
    out
}

/// Parse SVG path data into encoded verbs.
pub fn svg_path(source: &str) -> Option<Vec<f32>> {
    parse_path::from_svg(source).map(|path| encode_path(&path))
}

/// Replay a command stream into a picture.
pub fn record(commands: &[f32], bounds: &[f32], resources: &Resources) -> Result<Drawing> {
    let &[left, top, right, bottom] = bounds else {
        return Err("Recording bounds need four values.".into());
    };
    let bounds = Rect::new(left, top, right, bottom);
    let version = |svg| record_picture(bounds, |canvas| replay(canvas, commands, resources, svg));
    let differs = resources.pictures.iter().any(|p| p.svg.is_some());
    Ok(Drawing {
        picture: version(false)?,
        svg: differs.then(|| version(true)).transpose()?,
    })
}
