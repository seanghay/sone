//! Painting a laid out document.
pub mod export;
pub mod filter;
pub mod gradient;
pub mod images;
pub mod shape;
pub mod stream;

use skia_safe::{
    canvas::{SaveLayerRec, SrcRectConstraint},
    dash_path_effect, image_filters,
    paint::{Cap, Join, Style as PaintStyle},
    utils::parse_path,
    BlendMode, Canvas, ClipOp, Color4f, CubicResampler, FilterMode, Image, MipmapMode, Paint, Path,
    PathBuilder, PathFillType, Point, Rect, SamplingOptions, TileMode,
};

use crate::{
    css,
    css::{color, shadow::Shadow},
    doc::{Background, Fill, Kind, Node, Props, Text},
    error::Result,
    layout::table::Table,
    layout::{Boxed, TextLayout},
    paint::{gradient::Gradient, shape::Sides},
    text::fonts::Fonts,
    text::{place, Frame, Placed},
};

const BLACK: Color4f = Color4f::new(0., 0., 0., 1.);

pub struct Painter<'a> {
    pub canvas: &'a Canvas,
    pub fonts: &'a mut Fonts,
    pub images: &'a [Image],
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

fn gradient(gradient: &Gradient, area: Rect) -> Option<Paint> {
    let shader = gradient.shader(area)?;
    let mut paint = fill(BLACK);
    paint.set_shader(shader);
    Some(paint)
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

fn svg_path(source: &str) -> Path {
    parse_path::from_svg(source).unwrap_or_default()
}

fn border_color(props: &Props) -> Result<Color4f> {
    Ok(props.color("borderColor")?.unwrap_or(BLACK))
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
        self.scoped(|p| {
            let node = &*item.node;
            let area = Rect::from_xywh(x, y, item.width, item.height);
            p.transform(&node.props, area)?;
            match (node.kind, &node.text, &item.text) {
                (Kind::Text, Some(text), Some(layout)) => {
                    p.decorate(item, area)?;
                    return p.text(item, text, layout, area);
                }
                (Kind::Photo, ..) => return p.photo(node, Some(item), area),
                (Kind::Path, ..) => {
                    p.decorate(item, area)?;
                    return p.path(&node.props, area);
                }
                _ => p.decorate(item, area)?,
            }
            if let (Kind::ClipGroup, Some(clip)) = (node.kind, node.props.str("clipPath")) {
                p.clip(&svg_path(clip), area);
            }
            for child in &item.children {
                p.node(child, x + child.x, y + child.y)?;
            }
            if let Some(table) = &item.table {
                p.separators(&node.props, table, area)?;
            }
            Ok(())
        })
    }

    fn transform(&mut self, props: &Props, area: Rect) -> Result<()> {
        let canvas = self.canvas;
        // A layer composites the node as a group, but costs an offscreen
        // buffer, so it is only opened when something needs it.
        let opacity = props.num("opacity").unwrap_or(1.);
        let filters = props.list("filters");
        if opacity < 1. || !filters.is_empty() {
            let mut paint = faded(fill(BLACK), opacity);
            paint.set_image_filter(filter::parse(filters.iter().filter_map(|f| f.as_str()))?);
            canvas.save_layer(&SaveLayerRec::default().paint(&paint));
        }
        let shift = |key, size| props.length(key).map_or(0., |length| length.at(size));
        canvas.translate((
            shift("translateX", area.width()),
            shift("translateY", area.height()),
        ));
        let center = area.center();
        if let Some(degrees) = props.num("rotation").filter(|r| *r != 0.) {
            canvas.rotate(degrees, Some(center));
        }
        if let [sx, sy] = props.nums("scale")[..] {
            canvas.translate(center);
            canvas.scale((sx, sy));
            canvas.translate(-center);
        }
        Ok(())
    }

    /// Clip to a path given relative to the top left of `area`.
    fn clip(&mut self, path: &Path, area: Rect) {
        let path = path.with_offset((area.left, area.top));
        self.canvas.clip_path(&path, ClipOp::Intersect, true);
    }

    /// Shadows, backgrounds and border.
    fn decorate(&mut self, item: &Boxed, area: Rect) -> Result<()> {
        let node = &*item.node;
        let bordered = has_border(item);
        if node.background.is_none() && !bordered && node.shadows.is_empty() {
            return Ok(());
        }
        let outline = shape::outline(&node.props, item.width, item.height, true);
        let placed = outline.with_offset((area.left, area.top));
        let solid = |b: &Background| matches!(b, Background::Color(color) if color.a >= 1.);
        let opaque = node.background.iter().flatten().any(solid);
        self.shadows(node, &placed, area, opaque);
        if let Some(backgrounds) = &node.background {
            self.scoped(|p| {
                p.canvas.clip_path(&placed, ClipOp::Intersect, true);
                for background in backgrounds {
                    match background {
                        Background::Color(color) => {
                            p.canvas.draw_rect(area, &fill(*color));
                        }
                        Background::Gradient(value) => {
                            if let Some(paint) = gradient(value, area) {
                                p.canvas.draw_rect(area, &paint);
                            }
                        }
                        Background::Photo(photo) => p.scoped(|p| {
                            p.transform(&photo.props, area)?;
                            p.photo(photo, None, area)
                        })?,
                    }
                }
                Ok(())
            })?;
        }
        self.inset_shadows(item, area);
        if bordered {
            self.border(item, &node.props, &outline, area)?;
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
        self.canvas.save();
        if !opaque {
            self.canvas.clip_path(placed, ClipOp::Difference, true);
        }
        for item in shadows {
            let paint = shadow(item, item.color.unwrap_or(BLACK));
            if item.spread == 0. {
                self.canvas.draw_path(placed, &paint);
                continue;
            }
            let size = (area.width(), area.height());
            let path = shape::grown(&node.props, size, Sides::all(item.spread), true);
            let path = path.with_offset((area.left, area.top));
            self.canvas.draw_path(&path, &paint);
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
        self.canvas.save();
        self.canvas.clip_path(&inner(0.), ClipOp::Intersect, true);
        for shadow in shadows {
            let sigma = shadow.blur / 2.;
            // Everything around a hole the shape of the box.
            let (x, y) = shadow.offset;
            let reach = shadow.blur * 2. + shadow.spread.abs() + x.abs().max(y.abs()) + 1.;
            let hole = inner(shadow.spread).with_offset(shadow.offset);
            let mut path = PathBuilder::new();
            path.add_rect(area.with_outset((reach, reach)), None, None);
            path.add_path(&hole, None);
            let path = path.detach().with_fill_type(PathFillType::EvenOdd);
            let mut paint = fill(shadow.color.unwrap_or(BLACK));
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

    fn border(&mut self, item: &Boxed, props: &Props, outline: &Path, area: Rect) -> Result<()> {
        let sides = item.border;
        let color = border_color(props)?;
        if sides.left == sides.top && sides.top == sides.right && sides.right == sides.bottom {
            // Stroke at double width and clip away the outer half, which keeps
            // the border inside the box and follows its corners.
            let mut paint = stroke(color, sides.left * 2.);
            paint.set_stroke_join(Join::Round);
            let outline = outline.with_offset((area.left, area.top));
            self.canvas.save();
            self.canvas.clip_path(&outline, ClipOp::Intersect, true);
            self.canvas.draw_path(&outline, &paint);
            self.canvas.restore();
            return Ok(());
        }
        let line = |width: f32, from: (f32, f32), to: (f32, f32)| {
            if width > 0. {
                let mut paint = stroke(color, width);
                paint.set_stroke_cap(Cap::Square);
                self.canvas.draw_line(from, to, &paint);
            }
        };
        let (l, t, r, b) = (area.left, area.top, area.right, area.bottom);
        let (top, bottom) = (t + sides.top / 2., b - sides.bottom / 2.);
        let (left, right) = (l + sides.left / 2., r - sides.right / 2.);
        line(sides.top, (l, top), (r, top));
        line(sides.bottom, (l, bottom), (r, bottom));
        line(sides.left, (left, t), (left, b));
        line(sides.right, (right, t), (right, b));
        Ok(())
    }

    /// `item` is the photo's own box, or `None` when it fills another node.
    fn photo(&mut self, node: &Node, item: Option<&Boxed>, area: Rect) -> Result<()> {
        let props = &node.props;
        let image = props.num("image").map(|index| index as usize);
        let Some(image) = image.and_then(|index| self.images.get(index)) else {
            return Ok(());
        };
        let image = image.clone();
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
        let align = props.num("scaleAlignment").unwrap_or(0.5);
        let target = Rect::from_xywh(
            area.left + (width - fitted.0) * align,
            area.top + (height - fitted.1) * align,
            fitted.0,
            fitted.1,
        );

        let outline = shape::outline(props, width, height, false);
        let clip = props.str("clipPath").map(svg_path);
        if item.is_some() {
            let placed = clip.as_ref().unwrap_or(&outline);
            let placed = placed.with_offset((area.left, area.top));
            self.shadows(node, &placed, area, false);
        }
        self.scoped(|p| {
            p.clip(clip.as_ref().unwrap_or(&outline), area);
            for background in node.background.iter().flatten() {
                if let Background::Color(color) = background {
                    p.canvas.draw_rect(area, &fill(*color));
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
            p.canvas.draw_image_rect_with_sampling_options(
                &image,
                Some((&source, SrcRectConstraint::Strict)),
                target,
                sampling(props, scale),
                &fill(BLACK),
            );
            Ok(())
        })?;
        if let Some(item) = item {
            self.inset_shadows(item, area);
            if has_border(item) {
                self.border(item, props, &outline, area)?;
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

        if let Some(value) = props.str("fill") {
            let paint = match color::is_color(value) {
                true => fill(color::parse(value)?),
                false => {
                    let parsed = css::gradients(value)?;
                    let area = Rect::from_wh(size.0, size.1);
                    let first = parsed.get(0).map(Gradient::parse).transpose()?;
                    let paint = first.and_then(|first| gradient(&first, area));
                    paint.unwrap_or_else(|| fill(BLACK))
                }
            };
            let paint = faded(paint, props.num("fillOpacity").unwrap_or(1.));
            let path = match props.str("fillRule") {
                Some("evenodd") => path.with_fill_type(PathFillType::EvenOdd),
                _ => path.clone(),
            };
            self.canvas.draw_path(&path, &paint);
        }

        let width = props.num("strokeWidth").unwrap_or(1.);
        if let Some(color) = props.str("stroke").filter(|_| width > 0.) {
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
            if !dash.is_empty() {
                let offset = props.num("strokeDashOffset").unwrap_or(0.);
                paint.set_path_effect(dash_path_effect::new(&dash, offset));
            }
            self.canvas.draw_path(&path, &paint);
        }
        self.canvas.restore();
        Ok(())
    }

    /// Lines between table cells, except where a cell spans across them. They
    /// are drawn as one path, which is much cheaper than a line at a time.
    fn separators(&mut self, props: &Props, table: &Table, area: Rect) -> Result<()> {
        let width = props.num("borderWidth");
        let paint = stroke(border_color(props)?, width.unwrap_or(1.));
        if width == Some(0.) {
            return Ok(());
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
        self.canvas.draw_path(&path.detach(), &paint);
        Ok(())
    }

    fn text(&mut self, item: &Boxed, text: &Text, layout: &TextLayout, area: Rect) -> Result<()> {
        let Some(clip) = &text.clip_image else {
            return self.glyphs(item, text, layout, area);
        };
        self.scoped(|p| {
            p.canvas.save_layer(&SaveLayerRec::default());
            p.glyphs(item, text, layout, area)?;
            // Keep the image only where there are glyphs.
            let mut paint = fill(BLACK);
            paint.set_blend_mode(BlendMode::SrcATop);
            p.canvas.save_layer(&SaveLayerRec::default().paint(&paint));
            p.photo(clip, None, area)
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
        let ink = match &style.fill {
            Fill::Solid(color) => Ink::Color(*color),
            Fill::Gradients(list) => {
                let area = Rect::from_xywh(origin.0, origin.1, segment.width, segment.height());
                let paint = list.iter().filter_map(|g| gradient(g, area)).last();
                Ink::Paint(paint.unwrap_or_else(|| fill(BLACK)))
            }
        };
        self.run(placed, &ink)?;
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
