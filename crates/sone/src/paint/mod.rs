//! Painting a laid out document.
pub mod border;
pub mod effect;
pub mod export;
pub mod filter;
pub mod gradient;
pub mod images;
pub mod layer;
pub mod shape;
pub mod stream;
pub mod svg;

use skia_safe::{
    canvas::{SaveLayerRec, SrcRectConstraint},
    corner_path_effect, dash_path_effect, discrete_path_effect, image_filters,
    paint::{Cap, Join, Style as PaintStyle},
    trim_path_effect,
    utils::parse_path,
    BlendMode, Canvas, ClipOp, Color4f, CubicResampler, FilterMode, Image, MipmapMode, Paint, Path,
    PathBuilder, PathEffect, PathFillType, Picture, PictureRecorder, Point, Rect, SamplingOptions,
    TileMode,
};

use crate::{
    css,
    css::{color, length::Position, shadow::Shadow},
    doc::{Fill, Kind, Node, Props, Text},
    error::Result,
    layout::table::Table,
    layout::{Boxed, TextLayout},
    paint::{
        border::{Border, Line, Look},
        gradient::Gradient,
        layer::{Image as Background, Layer},
        shape::Sides,
        svg::{Brush, Mark},
    },
    text::fonts::Fonts,
    text::{place, Frame, Placed},
};

const BLACK: Color4f = Color4f::new(0., 0., 0., 1.);

/// Something recorded, to export as often as needed.
#[derive(Clone)]
pub struct Drawing {
    pub picture: Picture,
    /// The same for SVG, when that needs to be drawn in another way.
    pub svg: Option<Picture>,
}

impl Drawing {
    pub fn version(&self, svg: bool) -> &Picture {
        self.svg.as_ref().filter(|_| svg).unwrap_or(&self.picture)
    }
}

pub fn record(bounds: Rect, draw: impl FnOnce(&Canvas) -> Result<()>) -> Result<Picture> {
    let mut recorder = PictureRecorder::new();
    draw(recorder.begin_recording(bounds, false))?;
    recorder
        .finish_recording_as_picture(None)
        .ok_or_else(|| "Failed to record.".into())
}

pub struct Painter<'a> {
    pub canvas: &'a Canvas,
    pub fonts: &'a mut Fonts,
    pub images: &'a [Image],
    /// Draw for SVG: see `svg.rs`.
    svg: bool,
    /// How many marks there are.
    marks: u32,
    /// Whether anything was drawn that SVG needs in another way.
    pub layered: bool,
}

fn fill(color: Color4f) -> Paint {
    let mut paint = Paint::new(color, None);
    paint.set_anti_alias(true);
    paint
}

fn stroke(color: Color4f, width: f32) -> Paint {
    let mut paint = fill(color);
    paint.set_style(PaintStyle::Stroke);
    paint.set_stroke_width(width);
    paint.set_stroke_miter(10.);
    paint
}

fn faded(mut paint: Paint, alpha: f32) -> Paint {
    paint.set_alpha_f(paint.alpha_f() * alpha.clamp(0., 1.));
    paint
}

fn shadow(shadow: &Shadow, color: Color4f) -> Paint {
    // CSS gives a blur radius, which is twice the sigma.
    let sigma = shadow.blur / 2.;
    let mut paint = fill(BLACK);
    paint.set_image_filter(image_filters::drop_shadow_only(
        shadow.offset,
        (sigma, sigma),
        color,
        None,
        None,
        None,
    ));
    paint
}

/// What is in a rectangle but not in a path.
fn around(area: Rect, hole: &Path) -> Path {
    let mut path = PathBuilder::new();
    path.add_rect(area, None, None);
    path.add_path(hole, None);
    path.detach().with_fill_type(PathFillType::EvenOdd)
}

fn svg_path(source: &str) -> Path {
    parse_path::from_svg(source).unwrap_or_default()
}

/// How to read pixels when an image is drawn `scale` times its size.
fn sampling(props: &Props, scale: f32) -> SamplingOptions {
    if props.str("imageRendering") == Some("pixelated") {
        SamplingOptions::from(FilterMode::Nearest)
    } else if scale > 1. {
        CubicResampler::mitchell().into()
    } else {
        SamplingOptions::new(FilterMode::Linear, MipmapMode::Linear)
    }
}

impl<'a> Painter<'a> {
    pub fn new(canvas: &'a Canvas, fonts: &'a mut Fonts, images: &'a [Image], svg: bool) -> Self {
        Self {
            canvas,
            fonts,
            images,
            svg,
            marks: 0,
            layered: false,
        }
    }
}

impl Painter<'_> {
    pub fn document(&mut self, root: &Boxed) -> Result<()> {
        self.node(root, 0., 0.)
    }

    /// Run `draw` and undo any matrix, clip or layer it leaves behind.
    fn scoped(&mut self, draw: impl FnOnce(&mut Self) -> Result<()>) -> Result<()> {
        let depth = self.canvas.save();
        let result = draw(self);
        self.canvas.restore_to_count(depth);
        result
    }

    fn node(&mut self, item: &Boxed, x: f32, y: f32) -> Result<()> {
        let area = Rect::from_xywh(x, y, item.width, item.height);
        self.group(&item.node, area, |p| p.content(item, area))
    }

    fn content(&mut self, item: &Boxed, area: Rect) -> Result<()> {
        let node = &*item.node;
        match (node.kind, &node.text, &item.text) {
            (Kind::Text, Some(text), Some(layout)) => {
                self.decorate(item, area)?;
                self.text(item, text, layout, area)?;
            }
            (Kind::Photo, ..) => self.photo(node, Some(item), area, true)?,
            (Kind::Path, ..) => {
                self.decorate(item, area)?;
                self.path(&node.props, area)?;
            }
            (Kind::ClipGroup, ..) => {
                self.decorate(item, area)?;
                self.scoped(|p| {
                    if let Some(clip) = &node.clip {
                        p.clip(&clip.path((item.width, item.height)), area, true);
                    }
                    p.children(item, area)
                })?;
            }
            _ => {
                self.decorate(item, area)?;
                self.children(item, area)?;
                if let Some(table) = &item.table {
                    self.separators(node, table, area);
                }
            }
        }
        let outline = node.effects.as_ref().and_then(|e| e.outline.as_ref());
        if let Some(outline) = outline {
            Border {
                props: &node.props,
                area,
                outset: outline.offset + outline.width,
                widths: [outline.width; 4],
                look: outline.look,
                may_cut: node.kind != Kind::Photo,
            }
            .draw(self.canvas);
        }
        Ok(())
    }

    fn children(&mut self, item: &Boxed, area: Rect) -> Result<()> {
        let mut children: Vec<_> = item.children.iter().collect();
        // Sorting keeps the order of those that are equal.
        children.sort_by(|a, b| a.node.z_index.total_cmp(&b.node.z_index));
        children
            .into_iter()
            .try_for_each(|child| self.node(child, area.left + child.x, area.top + child.y))
    }

    /// Clip to a path given relative to the top left of `area`.
    fn clip(&mut self, path: &Path, area: Rect, smooth: bool) {
        let path = path.with_offset((area.left, area.top));
        self.canvas.clip_path(&path, ClipOp::Intersect, smooth);
    }

    /// Shadows, backgrounds and border.
    fn decorate(&mut self, item: &Boxed, area: Rect) -> Result<()> {
        let node = &*item.node;
        let bordered = has_border(item);
        if node.background.is_empty() && !bordered && node.shadows.is_empty() {
            return Ok(());
        }
        let outline = shape::outline(&node.props, item.width, item.height, true);
        let placed = outline.with_offset((area.left, area.top));
        let opaque = node.background.iter().any(Layer::is_opaque);
        self.shadows(node, &placed, area, opaque);
        if !node.background.is_empty() {
            let inner = Rect::new(
                area.left + item.border.left,
                area.top + item.border.top,
                area.right - item.border.right,
                area.bottom - item.border.bottom,
            );
            self.scoped(|p| {
                p.canvas.clip_path(&placed, ClipOp::Intersect, true);
                p.layers(&node.background, area, inner)
            })?;
        }
        self.inset_shadows(item, area);
        if bordered {
            self.border(item, area, true);
        }
        Ok(())
    }

    /// Shadows outside a box, whose outline is `placed`. They do not show
    /// through it, as in CSS. An opaque box covers its own, and then leaving
    /// them whole avoids a seam along its edge.
    fn shadows(&mut self, node: &Node, placed: &Path, area: Rect, opaque: bool) {
        let shadows = node.shadows.iter().filter(|shadow| !shadow.inset);
        if shadows.clone().next().is_none() {
            return;
        }
        self.layered = true;
        self.canvas.save();
        if !opaque && self.svg {
            // SVG can only clip to the inside of something.
            let everything = Rect::from(self.canvas.device_clip_bounds().unwrap_or_default());
            let everything = match self.canvas.local_to_device_as_3x3().invert() {
                Some(back) => back.map_rect(everything).0,
                None => area,
            };
            self.canvas
                .clip_path(&around(everything, placed), ClipOp::Intersect, true);
        } else if !opaque {
            self.canvas.clip_path(placed, ClipOp::Difference, true);
        }
        for item in shadows {
            let color = item.color.unwrap_or(BLACK);
            let grown;
            let path = match item.spread == 0. {
                true => placed,
                false => {
                    let size = (area.width(), area.height());
                    let path = shape::grown(&node.props, size, Sides::all(item.spread), true);
                    grown = path.with_offset((area.left, area.top));
                    &grown
                }
            };
            if self.svg {
                let path = path.with_offset(item.offset);
                // Drawing a path cannot fail.
                let _ = self.blurred(item.blur / 2., |p| {
                    p.canvas.draw_path(&path, &fill(color));
                    Ok(())
                });
            } else {
                self.canvas.draw_path(path, &shadow(item, color));
            }
        }
        self.canvas.restore();
    }

    /// Shadows that fall into a box from the inner edge of its border.
    fn inset_shadows(&mut self, item: &Boxed, area: Rect) {
        let node = &*item.node;
        let mut shadows = node.shadows.iter().filter(|shadow| shadow.inset).peekable();
        if shadows.peek().is_none() {
            return;
        }
        let size = (area.width(), area.height());
        let border = Sides {
            top: item.border.top,
            right: item.border.right,
            bottom: item.border.bottom,
            left: item.border.left,
        };
        let inner = |by: f32| {
            let sides = border.map(|width| -width - by);
            let path = shape::grown(&node.props, size, sides, true);
            path.with_offset((area.left, area.top))
        };
        self.layered = true;
        self.canvas.save();
        self.canvas.clip_path(&inner(0.), ClipOp::Intersect, true);
        for shadow in shadows {
            let sigma = shadow.blur / 2.;
            // Everything around a hole the shape of the box.
            let (x, y) = shadow.offset;
            let reach = shadow.blur * 2. + shadow.spread.abs() + x.abs().max(y.abs()) + 1.;
            let hole = inner(shadow.spread).with_offset(shadow.offset);
            let path = around(area.with_outset((reach, reach)), &hole);
            let mut paint = fill(shadow.color.unwrap_or(BLACK));
            if self.svg {
                let _ = self.blurred(sigma, |p| {
                    p.canvas.draw_path(&path, &paint);
                    Ok(())
                });
                continue;
            }
            if sigma > 0. {
                paint.set_image_filter(image_filters::blur(
                    (sigma, sigma),
                    TileMode::Decal,
                    None,
                    None,
                ));
            }
            self.canvas.draw_path(&path, &paint);
        }
        self.canvas.restore();
    }

    fn border(&mut self, item: &Boxed, area: Rect, may_cut: bool) {
        let sides = item.border;
        Border {
            props: &item.node.props,
            area,
            outset: 0.,
            widths: [sides.top, sides.right, sides.bottom, sides.left],
            look: item.node.border,
            may_cut,
        }
        .draw(self.canvas);
    }

    /// A paint that works in this output, from one SVG has no equivalent for.
    fn pixels(&mut self, paint: Paint, area: Rect) -> Brush {
        self.layered = true;
        let pixels = self.svg.then(|| svg::pixels(&paint, area)).flatten();
        pixels.unwrap_or_else(|| Brush::new(paint))
    }

    fn gradient(&mut self, value: &Gradient, area: Rect) -> Option<Brush> {
        let mut paint = fill(BLACK);
        paint.set_shader(value.shader(area)?);
        self.layered |= value.is_repeating() || value.is_radial();
        Some(if !value.is_vector() {
            self.pixels(paint, area)
        } else if value.is_repeating() {
            Brush::repeating(paint)
        } else {
            Brush::new(paint)
        })
    }

    /// The image of a photo node.
    fn image(&self, node: &Node) -> Option<Image> {
        let index = node.props.num("image")?;
        self.images.get(index as usize).cloned()
    }

    /// `item` is the photo's own box, or `None` when it fills another node.
    /// Edges are `smooth` unless it touches other tiles of a background.
    fn photo(&mut self, node: &Node, item: Option<&Boxed>, area: Rect, smooth: bool) -> Result<()> {
        let props = &node.props;
        let Some(image) = self.image(node) else {
            return Ok(());
        };
        let (width, height) = (area.width(), area.height());
        let source = Rect::from_iwh(image.width(), image.height());
        let ratio = source.width() / source.height();
        let wider = ratio > width / height;
        let fitted = match props.str("scaleType") {
            Some("cover") if wider => (height * ratio, height),
            Some("cover") => (width, width / ratio),
            Some("contain") if wider => (width, width / ratio),
            Some("contain") => (height * ratio, height),
            _ => (width, height),
        };
        let (x, y) = match props.str("objectPosition") {
            Some(text) => {
                let Position { x, y } = Position::parse(text)?;
                (x.at(width - fitted.0), y.at(height - fitted.1))
            }
            None => {
                let align = props.num("scaleAlignment").unwrap_or(0.5);
                ((width - fitted.0) * align, (height - fitted.1) * align)
            }
        };
        let target = Rect::from_xywh(area.left + x, area.top + y, fitted.0, fitted.1);

        let outline = shape::outline(props, width, height, false);
        let clip = node.clip.as_ref().map(|clip| clip.path((width, height)));
        if item.is_some() {
            let placed = clip.as_ref().unwrap_or(&outline);
            let placed = placed.with_offset((area.left, area.top));
            self.shadows(node, &placed, area, false);
        }
        self.scoped(|p| {
            p.clip(clip.as_ref().unwrap_or(&outline), area, smooth);
            for layer in &node.background {
                if let Background::Color(color) = layer.image {
                    p.canvas.draw_rect(area, &fill(color));
                }
            }
            let flip = |key| if props.flag(key) { -1. } else { 1. };
            let flip = (flip("flipHorizontal"), flip("flipVertical"));
            if flip != (1., 1.) {
                let center = target.center();
                p.canvas.translate(center);
                p.canvas.scale(flip);
                p.canvas.translate(-center);
            }
            let scale = (target.width() / source.width()).max(target.height() / source.height());
            let mut paint = fill(BLACK);
            paint.set_anti_alias(smooth);
            let pixelated = props.str("imageRendering") == Some("pixelated");
            p.layered |= pixelated;
            if pixelated && p.svg {
                p.mark(Mark::Open("style=\"image-rendering:pixelated\""));
            }
            p.canvas.draw_image_rect_with_sampling_options(
                &image,
                Some((&source, SrcRectConstraint::Strict)),
                target,
                sampling(props, scale),
                &paint,
            );
            if pixelated && p.svg {
                p.mark(Mark::Close);
            }
            Ok(())
        })?;
        if let Some(item) = item {
            self.inset_shadows(item, area);
            if has_border(item) {
                self.border(item, area, false);
            }
        }
        Ok(())
    }

    fn path(&mut self, props: &Props, area: Rect) -> Result<()> {
        let Some(source) = props.str("d").filter(|d| !d.is_empty()) else {
            return Ok(());
        };
        let path = svg_path(source);
        let bounds = props.nums("bounds");
        let scale = props.num("scalePath").unwrap_or(1.);
        let mut size = (100., 100.);
        self.canvas.save();
        self.canvas.translate((area.left, area.top));
        if let [left, top, right, bottom] = bounds[..] {
            size = ((right - left) * scale, (bottom - top) * scale);
            self.canvas.scale((scale, scale));
            self.canvas.translate((-left, -top));
        }

        // Rounding and roughness change the shape, and trimming only the stroke.
        let round = props.num("roundCorners").and_then(corner_path_effect::new);
        let rough = match props.nums("roughen")[..] {
            [amount, segment, seed] if amount > 0. => {
                discrete_path_effect::new(segment.max(0.1), amount, seed as u32)
            }
            _ => None,
        };
        let shape = then(round, rough);

        if let Some(value) = props.str("fill") {
            let mut brush = match color::is_color(value) {
                true => Brush::new(fill(color::parse(value)?)),
                false => {
                    let parsed = css::gradients(value)?;
                    let area = Rect::from_wh(size.0, size.1);
                    let first = parsed.get(0).map(Gradient::parse).transpose()?;
                    let brush = first.and_then(|first| self.gradient(&first, area));
                    brush.unwrap_or_else(|| Brush::new(fill(BLACK)))
                }
            };
            let opacity = props.num("fillOpacity").unwrap_or(1.);
            brush.paint = faded(brush.paint, opacity);
            brush.paint.set_path_effect(shape.clone());
            let path = match props.str("fillRule") {
                Some("evenodd") => path.with_fill_type(PathFillType::EvenOdd),
                _ => path.clone(),
            };
            self.brushed(&brush, |p| {
                p.canvas.draw_path(&path, &brush.paint);
                Ok(())
            })?;
        }

        let width = props.num("strokeWidth").unwrap_or(1.);
        let (from, to) = match props.nums("trim")[..] {
            [from, to] => (from.clamp(0., 1.), to.clamp(0., 1.)),
            _ => (0., 1.),
        };
        if let Some(color) = props.str("stroke").filter(|_| width > 0. && from < to) {
            let mut paint = stroke(color::parse(color)?, width);
            paint.set_stroke_cap(match props.str("strokeLineCap") {
                Some("round") => Cap::Round,
                Some("square") => Cap::Square,
                _ => Cap::Butt,
            });
            paint.set_stroke_join(match props.str("strokeLineJoin") {
                Some("round") => Join::Round,
                Some("bevel") => Join::Bevel,
                _ => Join::Miter,
            });
            if let Some(miter) = props.num("strokeMiterLimit") {
                paint.set_stroke_miter(miter);
            }
            let mut dash = props.nums("strokeDashArray");
            if dash.len() % 2 == 1 {
                dash.extend_from_within(..);
            }
            let offset = props.num("strokeDashOffset").unwrap_or(0.);
            let dash = match dash.is_empty() {
                true => None,
                false => dash_path_effect::new(&dash, offset),
            };
            let trim = trim_path_effect::new(from, to, None);
            paint.set_path_effect(then(then(shape, trim), dash));
            self.canvas.draw_path(&path, &paint);
        }
        self.canvas.restore();
        Ok(())
    }

    /// Lines between table cells, except where a cell spans across them. They
    /// are drawn as one path, which is much cheaper than a line at a time.
    fn separators(&mut self, node: &Node, table: &Table, area: Rect) {
        let width = node.props.num("borderWidth");
        let Look { lines, colors } = node.border;
        if width == Some(0.) || lines[0] == Line::None {
            return;
        }
        let shift = width.unwrap_or(0.);
        let mut path = PathBuilder::new();
        let mut run = |sizes: &[f32], hidden: &dyn Fn(usize) -> bool, at: &dyn Fn(f32) -> Point| {
            let (mut offset, mut start) = (0., None);
            for (index, size) in sizes.iter().enumerate() {
                match (hidden(index), start) {
                    (false, None) => start = Some(offset),
                    (true, Some(from)) => {
                        path.move_to(at(from));
                        path.line_to(at(offset));
                        start = None;
                    }
                    _ => {}
                }
                offset += size;
            }
            if let Some(from) = start {
                path.move_to(at(from));
                path.line_to(at(offset));
            }
        };
        let mut y = area.top + shift;
        for (row, height) in table.heights.iter().enumerate() {
            y += height;
            if row + 1 < table.heights.len() {
                run(&table.widths, &|c| table.crosses_row(row, c), &|x| {
                    Point::new(area.left + x, y)
                });
            }
        }
        let mut x = area.left + shift;
        for (column, width) in table.widths.iter().enumerate() {
            x += width;
            if column + 1 < table.widths.len() {
                run(&table.heights, &|r| table.crosses_column(r, column), &|y| {
                    Point::new(x, area.top + y)
                });
            }
        }
        let path = path.detach();
        let paint = border::dashes(stroke(colors[0], width.unwrap_or(1.)), lines[0], None);
        if lines[0] == Line::Double {
            // Two lines are the edges of a wide one with its middle left out.
            let line = paint.stroke_width() / 3.;
            for shift in [-line, line] {
                let path = path.with_offset((shift, shift));
                self.canvas.draw_path(&path, &stroke(colors[0], line));
            }
            return;
        }
        self.canvas.draw_path(&path, &paint);
    }

    fn text(&mut self, item: &Boxed, text: &Text, layout: &TextLayout, area: Rect) -> Result<()> {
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
            for segment in placed.iter().flatten().flatten() {
                p.segment(segment, origin)?;
            }
            Ok(())
        })
    }

    fn segment(&mut self, placed: &Placed, origin: (f32, f32)) -> Result<()> {
        let segment = placed.segment;
        let style = &*segment.style;
        let bar = style.font.size * 0.08;
        let line = |p: &Self, color: Option<Color4f>, y: f32, height: f32| {
            if let Some(color) = color {
                let area = Rect::from_xywh(placed.x, y, placed.width, height);
                p.canvas.draw_rect(area, &fill(color));
            }
        };
        line(self, style.underline, placed.baseline + bar, bar);
        line(self, style.overline, placed.top(), bar);
        line(self, style.highlight, placed.top(), segment.height());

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
        let middle = placed.baseline - (segment.ascent - segment.descent) / 2.;
        line(self, style.line_through, middle, bar);
        Ok(())
    }

    fn run(&mut self, placed: &Placed, ink: &Ink) -> Result<()> {
        let text = placed.segment.visible();
        if text.is_empty() {
            return Ok(());
        }
        let stretches = placed.stretch != 0. && placed.segment.spaces() > 0;
        if let (Some((shape, start, end)), false) = (&placed.segment.shape, stretches || placed.rtl)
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
        let font = &placed.segment.style.font;
        let stretched;
        let font = if stretches {
            stretched = font.with(|font| font.word_spacing += placed.stretch);
            &stretched
        } else {
            font
        };
        let at = (placed.x, placed.top());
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

/// One path effect after another.
fn then(first: Option<PathEffect>, second: Option<PathEffect>) -> Option<PathEffect> {
    match (first, second) {
        (Some(first), Some(second)) => Some(PathEffect::compose(second, first)),
        (first, second) => first.or(second),
    }
}

fn has_border(item: &Boxed) -> bool {
    let sides = item.border;
    sides.left != 0. || sides.top != 0. || sides.right != 0. || sides.bottom != 0.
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
