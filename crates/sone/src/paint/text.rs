//! Painting text and the lines along it.
use skia_safe::{
    canvas::SaveLayerRec, paint::Join, BlendMode, ClipOp, Color4f, Matrix, Paint, PathBuilder,
    Point, Rect,
};

use super::{
    border::{self, Line},
    fill, shadow, stroke,
    svg::Brush,
    Painter, BLACK,
};
use crate::{
    doc::{Decoration, Fill, Stroke, Text},
    error::Result,
    layout::{Boxed, TextLayout},
    text::{place, Frame, Placed},
};

/// The lines there can be along text.
#[derive(Clone, Copy, PartialEq)]
enum Along {
    Under,
    Over,
    Through,
}

/// A line along neighbours that share it, so that its pattern does not start
/// again at every word.
struct Run<'a> {
    decoration: &'a Decoration,
    /// What it is as thick as, unless the decoration says.
    usual: f32,
    /// Its top, if it were that thick.
    top: f32,
    left: f32,
    right: f32,
}

fn runs<'a>(line: &'a [Placed], along: Along) -> Vec<Run<'a>> {
    let mut out: Vec<Run> = Vec::new();
    for placed in line.iter().filter(|p| p.segment.inline.is_none()) {
        let (segment, style) = (placed.segment, &*placed.segment.style);
        let decoration = match along {
            Along::Under => &style.underline,
            Along::Over => &style.overline,
            Along::Through => &style.line_through,
        };
        let Some(decoration) = decoration else {
            continue;
        };
        let usual = style.font.size * 0.08;
        let top = match along {
            Along::Under => placed.baseline + decoration.offset.unwrap_or(usual),
            Along::Over => placed.top(),
            Along::Through => placed.baseline - (segment.ascent - segment.descent) / 2.,
        };
        let (left, right) = (placed.x, placed.x + placed.width);
        let last = out.last_mut().filter(|run| {
            (run.usual, run.top) == (usual, top)
                && run.decoration == decoration
                // Right-to-left lines go on to the left.
                && ((run.right - left).abs() < 0.1 || (run.left - right).abs() < 0.1)
        });
        match last {
            Some(run) => (run.left, run.right) = (run.left.min(left), run.right.max(right)),
            None => out.push(Run {
                decoration,
                usual,
                top,
                left,
                right,
            }),
        }
    }
    out
}

impl Painter<'_> {
    pub fn text(
        &mut self,
        item: &Boxed,
        text: &Text,
        layout: &TextLayout,
        area: Rect,
    ) -> Result<()> {
        let Some(clip) = &text.clip_image else {
            return self.glyphs(item, text, layout, area);
        };
        self.layered = true;
        if self.svg {
            return self.masked(
                false,
                |p| p.glyphs(item, text, layout, area),
                |p| p.photo(clip, None, area, true),
            );
        }
        self.scoped(|p| {
            p.canvas.save_layer(&SaveLayerRec::default());
            p.scoped(|p| p.photo(clip, None, area, true))?;
            // Keep the image only where there are glyphs.
            let mut paint = fill(BLACK);
            paint.set_blend_mode(BlendMode::DstIn);
            p.canvas.save_layer(&SaveLayerRec::default().paint(&paint));
            p.glyphs(item, text, layout, area)
        })
    }

    fn glyphs(&mut self, item: &Boxed, text: &Text, layout: &TextLayout, area: Rect) -> Result<()> {
        let frame = frame(item, text, text.options.orientation, (area.left, area.top));
        self.scoped(|p| {
            match text.options.orientation {
                90 => p.canvas.translate((area.right, area.top)),
                180 => p.canvas.translate((area.right, area.bottom)),
                270 => p.canvas.translate((area.left, area.bottom)),
                _ => p.canvas,
            };
            if matches!(text.options.orientation, 90 | 180 | 270) {
                p.canvas.rotate(text.options.orientation as f32, None);
            }
            let origin = match text.options.orientation {
                0 => (area.left, area.top),
                _ => (0., 0.),
            };
            let placed = place(&layout.paragraphs, &text.options, frame);
            placed
                .iter()
                .flatten()
                .try_for_each(|line| p.line(line, origin))
        })
    }

    fn line(&mut self, line: &[Placed], origin: (f32, f32)) -> Result<()> {
        for placed in line {
            if let Some(color) = placed.segment.style.highlight {
                let (width, height) = (placed.width, placed.segment.height());
                let area = Rect::from_xywh(placed.x, placed.top(), width, height);
                self.canvas.draw_rect(area, &fill(color));
            }
        }
        self.decorations(line, Along::Under);
        self.decorations(line, Along::Over);
        for placed in line {
            match placed.inline() {
                Some((boxed, x, y)) => self.node(boxed, x, y)?,
                None => self.segment(placed, origin)?,
            }
        }
        self.decorations(line, Along::Through);
        Ok(())
    }

    fn decorations(&self, line: &[Placed], along: Along) {
        for run in runs(line, along) {
            self.decoration(&run, along);
        }
    }

    fn decoration(&self, run: &Run, along: Along) {
        let Decoration {
            color,
            look,
            thickness,
            ..
        } = *run.decoration;
        let thick = thickness.unwrap_or(run.usual);
        let (left, right) = (run.left, run.right);
        // Lines through text grow both ways, others away from their top.
        let top = match along {
            Along::Through => run.top + (run.usual - thick) / 2.,
            _ => run.top,
        };
        let bar = |top: f32| {
            let area = Rect::new(left, top, right, top + thick);
            self.canvas.draw_rect(area, &fill(color));
        };
        match look {
            Stroke::Line(Line::Double) => {
                let (first, second) = match along {
                    Along::Under => (top, top + 2. * thick),
                    Along::Over => (top, top - 2. * thick),
                    Along::Through => (top - thick, top + thick),
                };
                bar(first);
                bar(second);
            }
            Stroke::Line(line @ (Line::Dashed | Line::Dotted)) => {
                let middle = top + thick / 2.;
                // Dots have round ends that stick out of the line.
                let inset = if line == Line::Dotted { thick / 2. } else { 0. };
                let length = right - left - 2. * inset;
                let paint = border::dashes(stroke(color, thick), line, Some((length, false)));
                let ends = ((left + inset, middle), (right - inset, middle));
                self.canvas.draw_line(ends.0, ends.1, &paint);
            }
            Stroke::Line(_) => bar(top),
            Stroke::Wavy => {
                // The same curve as in Chrome.
                let unit = thick.max(2.);
                let (step, swing) = (2. * unit, 3. * unit);
                let height = swing * 0.29;
                let middle = match along {
                    Along::Under => top + thick / 2. + height,
                    Along::Over => top + thick / 2. - height,
                    Along::Through => top + thick / 2.,
                };
                let mut path = PathBuilder::new();
                path.move_to((left, middle));
                let mut x = left;
                while x < right {
                    path.cubic_to(
                        (x + step, middle + swing),
                        (x + step, middle - swing),
                        (x + 2. * step, middle),
                    );
                    x += 2. * step;
                }
                let reach = height + thick;
                self.canvas.save();
                self.canvas.clip_rect(
                    Rect::new(left, middle - reach, right, middle + reach),
                    ClipOp::Intersect,
                    true,
                );
                self.canvas.draw_path(&path.detach(), &stroke(color, thick));
                self.canvas.restore();
            }
        }
    }

    fn segment(&mut self, placed: &Placed, origin: (f32, f32)) -> Result<()> {
        let segment = placed.segment;
        let style = &*segment.style;
        for item in &style.shadows {
            let color = item.color.unwrap_or(BLACK);
            self.layered = true;
            if self.svg {
                self.blurred(item.blur / 2., |p| {
                    p.canvas.translate(item.offset);
                    p.run(placed, &Ink::Color(color))
                })?;
                continue;
            }
            let paint = shadow(item, color);
            self.canvas
                .save_layer(&SaveLayerRec::default().paint(&paint));
            self.run(placed, &Ink::Color(color))?;
            self.canvas.restore();
        }
        if let Some((color, width)) = style.stroke {
            let mut paint = stroke(color, width);
            paint.set_stroke_join(Join::Round);
            paint.set_stroke_miter(2.);
            self.run(placed, &Ink::Paint(paint))?;
        }
        match &style.fill {
            Fill::Solid(color) => self.run(placed, &Ink::Color(*color))?,
            Fill::Gradients(list) => {
                let area = Rect::from_xywh(origin.0, origin.1, segment.width, segment.height());
                let brush = list.iter().filter_map(|g| self.gradient(g, area)).last();
                let brush = brush.unwrap_or_else(|| Brush::new(fill(BLACK)));
                self.brushed(&brush, |p| p.run(placed, &Ink::Paint(brush.paint.clone())))?;
            }
        }
        Ok(())
    }

    fn run(&mut self, placed: &Placed, ink: &Ink) -> Result<()> {
        let text = placed.segment.visible();
        if text.is_empty() {
            return Ok(());
        }
        let stretches = placed.stretch != 0. && placed.segment.spaces() > 0;
        let font = &placed.segment.style.font;
        // Skia writes text as text to SVG, without any of these.
        let special = !font.features.is_empty() || !font.axes.is_empty() || font.scale != 1.;
        self.layered |= special;
        let outlined = self.svg && special;
        if let (Some((shape, start, end)), false) =
            (&placed.segment.shape, stretches || placed.rtl || outlined)
        {
            let solid;
            let paint = match ink {
                Ink::Color(color) => {
                    solid = fill(*color);
                    &solid
                }
                Ink::Paint(paint) => paint,
            };
            let at = (placed.x, placed.top());
            if shape.paint(self.canvas, (*start, *end), at, paint) {
                return Ok(());
            }
        }
        let stretched;
        let font = if stretches {
            stretched = font.with(|font| font.word_spacing += placed.stretch);
            &stretched
        } else {
            font
        };
        let at = (placed.x + placed.hanging(), placed.top());
        if outlined {
            let solid;
            let paint = match ink {
                Ink::Color(color) => {
                    solid = fill(*color);
                    &solid
                }
                Ink::Paint(paint) => paint,
            };
            let mut run = self.fonts.build(font, text, placed.rtl, paint)?;
            run.visit(|_, run| {
                let Some(run) = run else { return };
                let origin = run.origin();
                let mut letters = PathBuilder::new();
                for (glyph, position) in run.glyphs().iter().zip(run.positions()) {
                    if let Some(path) = run.font().get_path(*glyph) {
                        let (x, y) = (origin.x + position.x, origin.y + position.y);
                        letters.add_path_with_transform(&path, &Matrix::translate((x, y)), None);
                    }
                }
                let place = Matrix::scale_translate((font.scale, 1.), at);
                let letters = letters.detach().make_transform(&place);
                self.canvas.draw_path(&letters, paint);
            });
            return Ok(());
        }
        match ink {
            Ink::Color(color) => {
                let run = self.fonts.paragraph(font, text, placed.rtl, *color)?;
                if font.scale == 1. {
                    run.paint(self.canvas, at);
                } else {
                    self.canvas.save();
                    self.canvas.translate(at).scale((font.scale, 1.));
                    run.paint(self.canvas, (0., 0.));
                    self.canvas.restore();
                }
            }
            Ink::Paint(paint) => {
                let mut run = self.fonts.build(font, text, placed.rtl, paint)?;
                if font.scale == 1. {
                    run.paint(self.canvas, at);
                } else {
                    // Scaling the canvas would distort outlines and gradients.
                    run.visit(|_, run| {
                        let Some(run) = run else { return };
                        let mut face = run.font().clone();
                        face.set_scale_x(font.scale);
                        let origin = run.origin();
                        let glyphs = run.positions().iter();
                        let glyphs = glyphs.map(|p| Point::new(p.x * font.scale, p.y));
                        self.canvas.draw_glyphs_at(
                            run.glyphs(),
                            glyphs.collect::<Vec<_>>().as_slice(),
                            (at.0 + origin.x * font.scale, at.1 + origin.y),
                            &face,
                            paint,
                        );
                    });
                }
            }
        }
        Ok(())
    }
}

enum Ink {
    /// A solid colour, whose shaped run can be cached.
    Color(Color4f),
    Paint(Paint),
}

/// The box a text node's lines are placed in. Turned text has its own axes, so
/// the padding and border it starts from are those of another side, and it starts
/// at the canvas origin, which drawing moves to the box.
pub fn frame(item: &Boxed, text: &Text, orientation: i32, origin: (f32, f32)) -> Frame {
    let sides = |rect: taffy::Rect<f32>| match orientation {
        90 => (rect.top, rect.bottom, rect.right),
        270 => (rect.bottom, rect.top, rect.left),
        _ => (rect.left, rect.right, rect.top),
    };
    let (border, padding) = (sides(item.border), sides(item.padding));
    let inset = if text.options.inset {
        padding
    } else {
        (0., 0., 0.)
    };
    let origin = match orientation {
        0 => origin,
        _ => (0., 0.),
    };
    Frame {
        x: origin.0 + border.0 + inset.0,
        y: origin.1 + border.2 + inset.2,
        extent: match orientation {
            90 | 270 => item.height,
            _ => item.width,
        },
        inset: border.0 + border.1 + padding.0 + padding.1,
    }
}
