//! Painting text and the lines along it.
use std::borrow::Cow;

use skia_safe::{
    canvas::SaveLayerRec,
    paint::{Join, Style as PaintStyle},
    BlendMode, Canvas, ClipOp, Color4f, Matrix, Paint, PathBuilder, Point, QuickReject, Rect,
};

use super::{
    border::{self, Line},
    fill,
    pdf::{self, Output},
    shadow, stroke,
    svg::Brush,
    Painter, BLACK,
};
use crate::{
    css::shadow::Shadow,
    doc::{Decoration, Fill, Node, Stroke, Text},
    error::Result,
    layout::{Boxed, TextLayout},
    text::{fonts::baseline, place, Frame, Placed, Upright},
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
            // Next to the letters, as there is no room below the baseline.
            Along::Under if style.font.vertical => {
                placed.baseline + style.font.size / 2. + decoration.offset.unwrap_or(0.)
            }
            Along::Over if style.font.vertical => {
                placed.baseline - style.font.size / 2. - decoration.thickness.unwrap_or(usual)
            }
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

/// All of some neighbours in a line.
fn bounds(line: &[Placed]) -> Rect {
    let area = |p: &Placed| Rect::from_xywh(p.x, p.top(), p.width, p.segment.height());
    let mut areas = line.iter().map(area);
    let first = areas.next().unwrap_or_default();
    areas.fold(first, |a, b| {
        Rect::new(
            a.left.min(b.left),
            a.top.min(b.top),
            a.right.max(b.right),
            a.bottom.max(b.bottom),
        )
    })
}

/// What a gradient goes over: all neighbours in a line that share it, as every
/// word can be a piece of its own.
fn wash(line: &[Placed], index: usize) -> Rect {
    let fill = &line[index].segment.style.fill;
    let same = |placed: &&Placed| placed.segment.style.fill == *fill;
    let before = line[..index].iter().rev().take_while(same).count();
    let after = line[index + 1..].iter().take_while(same).count();
    bounds(&line[index - before..=index + after])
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
            p.open_layer(&Paint::default());
            p.scoped(|p| p.photo(clip, None, area, true))?;
            // Keep the image only where there are glyphs.
            let mut paint = fill(BLACK);
            paint.set_blend_mode(BlendMode::DstIn);
            p.open_layer(&paint);
            p.glyphs(item, text, layout, area)
        })
    }

    fn glyphs(&mut self, item: &Boxed, text: &Text, layout: &TextLayout, area: Rect) -> Result<()> {
        let frame = frame(item, text, text.options.orientation, (area.left, area.top));
        let turn = match frame.vertical {
            Some(_) => 90,
            None => text.options.orientation,
        };
        self.scoped(|p| {
            if frame.vertical.is_some() {
                p.floats(layout, &frame)?;
            }
            match turn {
                90 => p.canvas.translate((area.right, area.top)),
                180 => p.canvas.translate((area.right, area.bottom)),
                270 => p.canvas.translate((area.left, area.bottom)),
                _ => p.canvas,
            };
            if matches!(turn, 90 | 180 | 270) {
                p.canvas.rotate(turn as f32, None);
            }
            if frame.vertical.is_none() {
                p.floats(layout, &frame)?;
            }
            let paragraphs = &layout.flow.paragraphs;
            let placed = place(&layout.flow, &text.options, frame);
            for (at, (lines, paragraph)) in placed.iter().zip(paragraphs).enumerate() {
                for (index, line) in lines.iter().enumerate() {
                    let last = index + 1 == lines.len() && at + 1 < placed.len();
                    let goes_on = paragraph.lines[index].trimmed || last;
                    p.line(line, &frame, &item.node, goes_on)?;
                }
            }
            Ok(())
        })
    }

    fn floats(&mut self, layout: &TextLayout, frame: &Frame) -> Result<()> {
        for float in &layout.flow.floats {
            let (boxed, x, y) = frame.float(float);
            self.node(boxed, x, y)?;
        }
        Ok(())
    }

    /// `goes_on` is whether a space separates it from the text after it.
    fn line(&mut self, line: &[Placed], frame: &Frame, node: &Node, goes_on: bool) -> Result<()> {
        let mut tag = 0;
        if self.is_pdf() {
            let area = bounds(line);
            // Letters, shadows and boxes can reach out of the line.
            let far = area.with_outset((area.height() * 4., area.height() * 4.));
            let plain =
                |p: &Placed| p.segment.inline.is_none() && p.segment.style.shadows.is_empty();
            if self.canvas.quick_reject(&far) && line.iter().all(plain) {
                return Ok(());
            }
            tag = self.tag_of_line(node, area);
        }
        for run in line.chunk_by(|a, b| a.segment.link == b.segment.link) {
            let segment = run[0].segment;
            if let Some(link) = &segment.style.link {
                self.link(bounds(run), link, segment.link);
            }
        }
        for placed in line {
            if let Some(color) = placed.segment.style.highlight {
                let (width, height) = (placed.width, placed.segment.height());
                let area = Rect::from_xywh(placed.x, placed.top(), width, height);
                self.canvas.draw_rect(area, &fill(color));
            }
        }
        self.decorations(line, Along::Under);
        self.decorations(line, Along::Over);
        for (index, placed) in line.iter().enumerate() {
            if let Some((boxed, x, y)) = placed.inline(frame) {
                self.scoped(|p| {
                    if let Some(Upright { corner, .. }) = frame.vertical {
                        p.canvas
                            .rotate(-90., None)
                            .translate((-corner.0, -corner.1));
                    }
                    p.node(boxed, x, y)
                })?;
                continue;
            }
            let segment = placed.segment;
            let space = match line.get(index + 1) {
                _ if segment.text.ends_with(' ') => true,
                Some(next) => {
                    next.segment.text.starts_with(' ') && next.segment.text.trim().is_empty()
                }
                None => goes_on,
            };
            let before = match segment.link {
                // Nobody wants to hear the dots.
                _ if segment.tab => self.tag(pdf::ARTIFACT),
                link if link > 0 && tag > 0 => self.tag(link),
                _ => self.tag(tag),
            };
            self.segment(line, index, space)?;
            self.tag(before);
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

    fn segment(&mut self, line: &[Placed], index: usize, space: bool) -> Result<()> {
        let placed = &line[index];
        let segment = placed.segment;
        let style = &*segment.style;
        let vertical = style.font.vertical;
        let turned = |shadow: &Shadow| Shadow {
            offset: (shadow.offset.1, -shadow.offset.0),
            ..shadow.clone()
        };
        let shadows: Cow<[Shadow]> = match vertical {
            true => style.shadows.iter().map(turned).collect(),
            false => (&style.shadows).into(),
        };
        for item in shadows.iter() {
            let color = item.color.unwrap_or(BLACK);
            self.layered = true;
            if self.svg {
                self.blurred(item.blur / 2., |p| {
                    p.canvas.translate(item.offset);
                    p.run(placed, &Ink::Color(color), space)
                })?;
                continue;
            }
            let paint = shadow(item, color);
            self.canvas
                .save_layer(&SaveLayerRec::default().paint(&paint));
            self.run(placed, &Ink::Color(color), space)?;
            self.canvas.restore();
        }
        let outline = style.stroke.filter(|(color, _)| color.a > 0.);
        let is_seen = outline.is_some() || !shadows.is_empty();
        if let Some((color, width)) = outline {
            let mut paint = stroke(color, width);
            paint.set_stroke_join(Join::Round);
            paint.set_stroke_miter(2.);
            self.run(placed, &Ink::Paint(paint), space)?;
        }
        match &style.fill {
            // Nobody would expect to find it in a PDF. What is only an outline
            // or a shadow is still text, though.
            Fill::Solid(color) if color.a <= 0. && !is_seen => {}
            Fill::Solid(color) => self.run(placed, &Ink::Color(*color), space)?,
            Fill::Gradients(list) => {
                let mut area = wash(line, index);
                if vertical {
                    // Where it is on the page.
                    area = Rect::new(-area.bottom, area.left, -area.top, area.right);
                }
                let brush = list.iter().filter_map(|g| self.gradient(g, area)).last();
                let mut brush = brush.unwrap_or_else(|| Brush::new(fill(BLACK)));
                if let (true, Some(shader)) = (vertical, brush.paint.shader()) {
                    let shader = shader.with_local_matrix(&Matrix::rotate_deg(-90.));
                    brush.paint.set_shader(shader);
                }
                let ink = Ink::Paint(brush.paint.clone());
                self.brushed(&brush, |p| p.run(placed, &ink, space))?;
            }
        }
        Ok(())
    }

    /// Draw the letters of a segment, with a space after them in PDFs if the text
    /// goes on.
    fn run(&mut self, placed: &Placed, ink: &Ink, space: bool) -> Result<()> {
        let text = placed.segment.visible();
        if text.is_empty() {
            return Ok(());
        }
        let stretches = placed.stretch != 0. && placed.segment.spaces() > 0;
        let font = &placed.segment.style.font;
        // Skia writes text as text to SVG, without any of these.
        let mut special =
            !font.features.is_empty() || !font.axes.is_empty() || font.scale != 1. || font.vertical;
        if !special && !self.layered && self.output == Output::Any || self.svg {
            special |= !self.runs(placed)?.iter().all(|run| run.is_plain(text));
        }
        self.layered |= special;
        let solid;
        let paint = match ink {
            Ink::Color(color) => {
                solid = fill(*color);
                &solid
            }
            Ink::Paint(paint) => paint,
        };
        if self.is_pdf() || (self.svg && special) {
            let runs = self.runs(placed)?;
            let is_outline = paint.style() != PaintStyle::Fill;
            if is_outline && self.output == Output::Any && !self.svg {
                draw(self.canvas, &runs, paint);
            } else if is_outline || self.svg {
                // The letters themselves follow, and should not be there twice.
                self.canvas.draw_path(&pdf::outline(&runs), paint);
            } else {
                self.write(runs, text, space, placed.rtl, paint);
            }
            return Ok(());
        }
        if font.vertical || placed.apart != 0. {
            draw(self.canvas, &self.runs(placed)?, paint);
            return Ok(());
        }
        if let (Some((shape, start, end)), false) =
            (&placed.segment.shape, stretches || !placed.is_level())
        {
            let at = (placed.x, placed.baseline);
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
        let at = |baseline| (placed.x + placed.hanging(), placed.baseline - baseline);
        match ink {
            Ink::Color(color) => {
                let (run, baseline) = self.fonts.paragraph(font, text, placed.rtl, *color)?;
                let at = at(baseline);
                if font.scale == 1. {
                    run.paint(self.canvas, at);
                } else {
                    self.canvas.save();
                    self.canvas.translate(at).scale((font.scale, 1.));
                    run.paint(self.canvas, (0., 0.));
                    self.canvas.restore();
                }
            }
            Ink::Paint(paint) if font.scale == 1. => {
                let mut run = self.fonts.build(font, text, placed.rtl, paint)?;
                let at = at(baseline(&mut run));
                run.paint(self.canvas, at);
            }
            Ink::Paint(paint) => {
                // Scaling the canvas would distort outlines and gradients.
                draw(self.canvas, &self.runs(placed)?, paint);
            }
        }
        Ok(())
    }

    /// The glyphs of a segment, where they are drawn.
    fn runs(&mut self, placed: &Placed) -> Result<Vec<pdf::Run>> {
        let segment = placed.segment;
        let stretches = placed.stretch != 0. && segment.spaces() > 0;
        if let (Some((shape, start, end)), false) =
            (&segment.shape, stretches || !placed.is_level())
        {
            let at = (placed.x, placed.baseline);
            if let Some(runs) = shape.runs((*start, *end), at, placed.apart) {
                return Ok(runs);
            }
        }
        let font = segment.style.font.with(|font| {
            if stretches {
                font.word_spacing += placed.stretch;
            }
        });
        let x = placed.x + placed.hanging();
        let runs = self.fonts.runs(&font, segment.visible(), placed.rtl)?;
        let moved = |run: &pdf::Run| pdf::Run {
            origin: match font.vertical {
                true => Point::new(x, placed.top()) + run.origin,
                false => Point::new(x + run.origin.x, placed.baseline),
            },
            ..run.clone()
        };
        Ok(runs.iter().map(moved).collect())
    }
}

fn draw(canvas: &Canvas, runs: &[pdf::Run], paint: &Paint) {
    for run in runs {
        run.draw(canvas, paint, |origin, paint| {
            canvas.draw_glyphs_at(&run.ids, &run.positions[..], origin, &run.font, paint);
        });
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
    let vertical = text.options.vertical;
    let orientation = if vertical.is_some() { 90 } else { orientation };
    let sides = |rect: taffy::Rect<f32>| match orientation {
        90 => (rect.top, rect.bottom, rect.right),
        270 => (rect.bottom, rect.top, rect.left),
        _ => (rect.left, rect.right, rect.top),
    };
    let (border, padding) = (sides(item.border), sides(item.padding));
    let around = item.border.left + item.border.right + item.padding.left + item.padding.right;
    let vertical = vertical.map(|first| Upright {
        corner: (origin.0 + item.width, origin.1),
        room: item.width - around,
        first,
    });
    let origin = match orientation {
        0 => origin,
        _ => (0., 0.),
    };
    Frame {
        x: origin.0 + border.0 + padding.0,
        y: origin.1 + border.2 + padding.2,
        extent: match orientation {
            90 | 270 => item.height,
            _ => item.width,
        },
        inset: border.0 + border.1 + padding.0 + padding.1,
        vertical,
    }
}
