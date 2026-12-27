//! What a PDF has besides drawing: text that can be read, links, tags for
//! assistive technology, and facts about the document.
use std::{ffi::CString, sync::LazyLock};

use serde_json::Value;
use skia_safe::{
    canvas::SaveLayerRec, pdf, Canvas, Data, Font, GlyphId, Matrix, Paint, Path, PathBuilder,
    Point, Rect,
};

use super::{export::Page, faded, fill, svg::Mark, Painter, BLACK};
use crate::{
    css::link::Link,
    doc::{Kind, Node},
    error::Result,
    text::fonts::Fonts,
};

/// What a picture is for. Keep in step with `Output` in `src/engine/types.ts`.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Output {
    Image,
    /// Any format, SVG included.
    Any,
    Pdf,
    TaggedPdf,
    /// The bands of a tagged PDF, which are not read out on every page.
    Header,
    Footer,
}

impl Output {
    pub fn new(index: u32) -> Result<Self> {
        Ok(match index {
            0 => Self::Image,
            1 => Self::Any,
            2 => Self::Pdf,
            3 => Self::TaggedPdf,
            4 => Self::Header,
            5 => Self::Footer,
            _ => return Err(format!("Invalid output {index}.")),
        })
    }

    fn is_tagged(self) -> bool {
        matches!(self, Self::TaggedPdf | Self::Header | Self::Footer)
    }
}

/// Added to the id of a node to get that of its link. Keep in step with
/// `src/render/tags.ts`.
const LINK: i32 = 1 << 24;

/// Lines and backgrounds, which are not worth reading out.
pub const ARTIFACT: i32 = pdf::node_id::LAYOUT_ARTIFACT;

/// The id of a node among the tags, where zero stands for nothing.
fn tag_of(node: &Node) -> i32 {
    node.id as i32 + 1
}

/// Something to add once all is drawn, so that it does not end up in a layer
/// that becomes pixels.
pub enum Note {
    Link {
        matrix: Matrix,
        area: Rect,
        link: Link,
        tag: i32,
    },
    Anchor {
        at: Point,
        name: String,
    },
}

/// Mark what is drawn next as decoration.
pub fn begin(canvas: &skia_safe::Canvas, output: Output) {
    if output.is_tagged() {
        pdf::set_node_id(canvas, ARTIFACT);
    }
}

/// The tag of what is drawn next.
pub struct Tags {
    current: i32,
    /// Whether everything goes to the current one, as in a figure.
    held: bool,
    /// How often content was tagged.
    count: u32,
}

impl Tags {
    pub fn new(output: Output) -> Self {
        Self {
            current: match output {
                Output::Header => pdf::node_id::PAGINATION_HEADER_ARTIFACT,
                Output::Footer => pdf::node_id::PAGINATION_FOOTER_ARTIFACT,
                _ => ARTIFACT,
            },
            held: matches!(output, Output::Header | Output::Footer),
            count: 0,
        }
    }
}

/// Skia's annotations end with a zero.
fn data(text: &str) -> Data {
    Data::new_copy(&[text.as_bytes(), b"\0"].concat())
}

impl Painter<'_> {
    /// Whether this may end up in a PDF. A canvas can.
    pub fn is_pdf(&self) -> bool {
        self.output != Output::Image && !self.svg
    }

    /// Tag what is drawn next. Returns the tag before.
    pub fn tag(&mut self, tag: i32) -> i32 {
        let before = self.tags.current;
        if !self.tags.held {
            self.tags.current = tag;
            self.tags.count += u32::from(tag > 0);
            self.retag();
        }
        before
    }

    /// Repeat the tag, for after a layer.
    pub fn retag(&self) {
        if self.output.is_tagged() {
            pdf::set_node_id(self.canvas, self.tags.current);
        }
    }

    /// Open a layer. What is in it has tags of its own, so the layer has none,
    /// unless all of it belongs to one.
    pub fn open_layer(&self, paint: &Paint) -> usize {
        let has_tags = self.output.is_tagged() && !self.tags.held;
        if has_tags {
            pdf::set_node_id(self.canvas, 0);
        }
        let depth = self
            .canvas
            .save_layer(&SaveLayerRec::default().paint(paint));
        if has_tags {
            self.retag();
        }
        depth
    }

    /// Whether this part of the document belongs to the page being drawn.
    fn is_on_page(&self, area: Rect) -> bool {
        let (area, _) = self.canvas.local_to_device_as_3x3().map_rect(area);
        area.bottom > self.band.0 && area.top < self.band.1
    }

    /// The tag of a line of text, unless it belongs to another page.
    pub fn tag_of_line(&self, node: &Node, area: Rect) -> i32 {
        match self.is_on_page(area) {
            true => tag_of(node),
            false => self.tags.current,
        }
    }

    /// Draw a node with what links and tags it needs. In columns, `area` can be
    /// only a part of the `whole` box.
    pub fn annotated(
        &mut self,
        node: &Node,
        area: Rect,
        whole: Rect,
        draw: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        if self.output == Output::Image {
            return draw(self);
        }
        if let Some(link) = &node.link {
            // On what is drawn, wherever a transform puts that.
            self.canvas.save();
            let transform = node.effects.as_ref().and_then(|e| e.transform.as_ref());
            if let Some(transform) = transform {
                self.canvas.concat(&transform.matrix(whole));
            }
            self.link(area, link, LINK + tag_of(node));
            self.canvas.restore();
        }
        // There is only one place to go to, which is where it begins.
        let Some(name) = node.anchor.as_ref().filter(|_| area.top <= whole.top) else {
            return self.tagged(node, area, draw);
        };
        if self.svg {
            let name = name.replace('&', "&amp;").replace('"', "&quot;");
            self.mark(Mark::Open(&format!("id=\"{}\"", name.replace('<', "&lt;"))));
            self.tagged(node, area, draw)?;
            self.mark(Mark::Close);
            return Ok(());
        }
        self.layered = true;
        let at = Point::new(area.left, area.top);
        let at = self.canvas.local_to_device_as_3x3().map_point(at);
        if at.y >= self.band.0 && at.y < self.band.1 {
            self.notes.push(Note::Anchor {
                at,
                name: name.clone(),
            });
        }
        self.tagged(node, area, draw)
    }

    fn tagged(
        &mut self,
        node: &Node,
        area: Rect,
        draw: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        if !self.output.is_tagged() || self.tags.held || !self.is_on_page(area) {
            return draw(self);
        }
        let figure = match node.alt.as_deref() {
            Some("") => Some(self.tags.current),
            Some(_) => Some(tag_of(node)),
            None => (node.kind == Kind::Photo).then(|| tag_of(node)),
        };
        if let Some(tag) = figure {
            let before = self.tag(tag);
            self.tags.held = true;
            let result = draw(self);
            self.tags.held = false;
            self.tag(before);
            return result;
        }
        let count = self.tags.count;
        draw(self)?;
        if node.kind == Kind::TableCell && self.tags.count == count {
            // Skia leaves out elements without content, and then the cells after
            // an empty one would be in the wrong column.
            let before = self.tag(tag_of(node));
            // Too faint to be seen, but not nothing.
            let dot = Rect::from_xywh(area.left, area.top, 1., 1.);
            self.canvas.draw_rect(dot, &faded(fill(BLACK), 0.001));
            self.tag(before);
        }
        Ok(())
    }

    /// Draw glyphs together with the text they stand for, so that it can be copied,
    /// searched and read out. `space` adds one at the end, for text that goes on.
    pub fn write(&mut self, runs: Vec<Run>, text: &str, space: bool, rtl: bool, paint: &Paint) {
        let end = text.trim_end().len();
        let first = |run: &Run| run.starts.iter().min().map(|at| *at as usize);
        let mut firsts: Vec<usize> = runs.iter().filter_map(first).collect();
        firsts.sort_unstable();
        for mut run in runs {
            let Some(from) = first(&run) else { continue };
            // Up to where the next font takes over.
            let next = firsts.iter().copied().find(|at| *at > from);
            let to = next.unwrap_or(end).max(from);
            let mut part = text.get(from..to).unwrap_or("").to_string();
            run.starts.iter_mut().for_each(|at| *at -= from as u32);
            part = with_forms(&mut run, &part, self.fonts);
            let blank = run.font.unichar_to_glyph(' ' as i32);
            if space && next.is_none() && blank != 0 && !part.is_empty() {
                let cluster = part.len() as u32;
                part.push(' ');
                let width = |glyph: GlyphId| {
                    let mut width = [0.];
                    run.font.get_widths(&[glyph], &mut width);
                    width[0]
                };
                if rtl {
                    let x = run.positions[0].x - width(blank);
                    run.ids.insert(0, blank);
                    run.positions.insert(0, Point::new(x, 0.));
                    run.starts.insert(0, cluster);
                } else {
                    let last = run.ids.len() - 1;
                    let mut at = run.positions[last];
                    if run.upright {
                        at.y += run.font.size();
                    } else {
                        at = Point::new(at.x + width(run.ids[last]), 0.);
                    }
                    run.ids.push(blank);
                    run.positions.push(at);
                    run.starts.push(cluster);
                }
            }
            let Run {
                font,
                ids,
                positions,
                starts,
                ..
            } = &run;
            let canvas = self.canvas;
            let fits = starts.iter().all(|at| part.is_char_boundary(*at as usize));
            run.draw(canvas, paint, |origin, paint| {
                if part.is_empty() || !fits {
                    canvas.draw_glyphs_at(ids, positions.as_slice(), origin, font, paint);
                } else {
                    canvas.draw_glyphs_utf8(ids, positions, starts, &part, origin, font, paint);
                }
            });
        }
    }

    /// Make an area lead somewhere.
    pub fn link(&mut self, area: Rect, link: &Link, tag: i32) {
        if self.output == Output::Image || !self.is_on_page(area) {
            return;
        }
        // SVG has another way to write these.
        self.layered |= matches!(link, Link::Anchor(_));
        self.notes.push(Note::Link {
            matrix: self.canvas.local_to_device_as_3x3(),
            area,
            link: link.clone(),
            tag,
        });
    }

    /// Add the links and the places they lead to.
    pub fn write_notes(&mut self) {
        for note in std::mem::take(&mut self.notes) {
            self.canvas.save();
            match note {
                Note::Link {
                    matrix,
                    area,
                    link,
                    tag,
                } => {
                    self.canvas.set_matrix(&matrix.into());
                    self.tag(tag);
                    match link {
                        Link::Url(url) => self.canvas.annotate_rect_with_url(area, &data(&url)),
                        Link::Anchor(name) if self.svg => self
                            .canvas
                            .annotate_rect_with_url(area, &data(&format!("#{name}"))),
                        Link::Anchor(name) => {
                            self.canvas.annotate_link_to_destination(area, &data(&name))
                        }
                    };
                }
                Note::Anchor { at, name } => {
                    self.canvas.reset_matrix();
                    self.canvas.annotate_named_destination(at, &data(&name));
                }
            }
            self.canvas.restore();
        }
    }
}

/// Glyphs of one font, and where in a text each of them comes from.
#[derive(Clone)]
pub struct Run {
    pub font: Font,
    pub ids: Vec<GlyphId>,
    pub positions: Vec<Point>,
    pub starts: Vec<u32>,
    pub origin: Point,
    /// Whether the glyphs are upright on a line that is turned by 90°. Their
    /// positions are then those on the page.
    pub upright: bool,
}

impl Run {
    /// Whether each glyph is the one its font has for a single letter. Any other,
    /// such as a ligature, a joined letter or a Khmer subscript, is missing in
    /// what Skia writes as text to an SVG.
    pub fn is_plain(&self, text: &str) -> bool {
        let letter = |at: u32| text.get(at as usize..).and_then(|rest| rest.chars().next());
        let is_own = |(id, at): (&GlyphId, &u32)| {
            letter(*at).is_some_and(|c| self.font.unichar_to_glyph(c as i32) == *id)
        };
        (self.starts.is_sorted_by(|a, b| a < b) || self.starts.is_sorted_by(|a, b| a > b))
            && self.ids.iter().zip(&self.starts).all(is_own)
    }

    pub fn outline(&self, letters: &mut PathBuilder) {
        let turn = self.turn();
        for (glyph, position) in self.ids.iter().zip(&self.positions) {
            if let Some(path) = self.font.get_path(*glyph) {
                let at = match &turn {
                    Some(turn) => *turn * Matrix::translate(*position),
                    None => Matrix::translate(*position + self.origin),
                };
                letters.add_path_with_transform(&path, &at, None);
            }
        }
    }

    /// From positions to the line they are on, if that is turned.
    fn turn(&self) -> Option<Matrix> {
        let turn = || Matrix::translate(self.origin) * Matrix::rotate_deg(-90.);
        self.upright.then(turn)
    }

    /// Draw the glyphs with `draw`, which gets the origin and paint to use.
    pub fn draw(&self, canvas: &Canvas, paint: &Paint, draw: impl FnOnce(Point, &Paint)) {
        let Some(turn) = self.turn() else {
            return draw(self.origin, paint);
        };
        let mut paint = paint.clone();
        // Gradients are not turned back with the letters.
        if let (Some(shader), Some(back)) = (paint.shader(), turn.invert()) {
            paint.set_shader(shader.with_local_matrix(&back));
        }
        canvas.save();
        canvas.concat(&turn);
        draw(Point::default(), &paint);
        canvas.restore();
    }
}

pub fn outline(runs: &[Run]) -> Path {
    let mut letters = PathBuilder::new();
    runs.iter().for_each(|run| run.outline(&mut letters));
    letters.detach()
}

/// Write Arabic letters as the shapes they have, if the font has a character for
/// that, which readers turn back into letters. Without them Skia has to note the
/// letter next to each glyph, and Chrome and Preview then read them backwards.
fn with_forms(run: &mut Run, text: &str, fonts: &mut Fonts) -> String {
    let is_arabic = |c| matches!(c, '\u{600}'..='\u{6ff}' | '\u{750}'..='\u{77f}');
    // From right to left, the first letter is the last glyph.
    if !text.contains(is_arabic) || !run.starts.is_sorted_by(|a, b| a >= b) {
        return text.into();
    }
    let forms = fonts.forms(&run.font);
    if forms.is_empty() {
        return text.into();
    }
    // In the order of the text, which is from the last glyph to the first.
    let mut out = String::new();
    let count = run.ids.len();
    let mut last = count;
    while last > 0 {
        let start = run.starts[last - 1];
        let first = (0..last)
            .rfind(|&i| run.starts[i] != start)
            .map_or(0, |i| i + 1);
        let end = match first {
            0 => text.len(),
            _ => run.starts[first - 1] as usize,
        };
        let at = out.len() as u32;
        let letters = text.get(start as usize..end).unwrap_or("");
        let glyph = run.ids[first];
        // On its own a letter can have the glyph it always has.
        let plain = letters.chars().next();
        let plain = plain.map(|letter| run.font.unichar_to_glyph(letter as i32));
        match forms.get(&glyph) {
            Some(form) if last - first == 1 && plain != Some(glyph) => out.push(*form),
            _ => out.push_str(letters),
        }
        run.starts[first..last].fill(at);
        last = first;
    }
    out
}

type Element = pdf::StructureElementNode<'static>;

/// Skia keeps pointers to these.
static NAMES: LazyLock<Vec<CString>> = LazyLock::new(|| {
    let names = [
        "Table", "ColSpan", "RowSpan", "Scope", "Column", "Row", "Both",
    ];
    names.map(|name| CString::new(name).unwrap()).into()
});

fn name(text: &str) -> Option<&'static CString> {
    NAMES.iter().find(|name| name.as_bytes() == text.as_bytes())
}

/// One tag with those inside it, as `src/render/tags.ts` wrote them.
fn element(value: &Value) -> Element {
    let text = |key: &str| value[key].as_str().unwrap_or("");
    let mut element = Element::new(text("type"));
    element.set_alt(text("alt"));
    if let Some(id) = value["id"].as_i64() {
        element.set_node_id(id as i32);
    }
    let table = name("Table").unwrap();
    for (key, attribute) in [("colspan", "ColSpan"), ("rowspan", "RowSpan")] {
        if let (Some(count), Some(attribute)) = (value[key].as_i64(), name(attribute)) {
            element
                .attributes_mut()
                .append_int(table, attribute, count as i32);
        }
    }
    if let (Some(scope), Some(attribute)) = (name(text("scope")), name("Scope")) {
        element
            .attributes_mut()
            .append_name(table, attribute, scope);
    }
    for child in value["children"].as_array().into_iter().flatten() {
        element.append_child(self::element(child));
    }
    element
}

/// `[year, month, day, hour, minute, second, day of week]` in UTC.
fn date(value: &Value) -> Option<pdf::DateTime> {
    let parts: Vec<_> = value.as_array()?.iter().filter_map(Value::as_u64).collect();
    let [year, month, day, hour, minute, second, day_of_week] = parts[..] else {
        return None;
    };
    Some(pdf::DateTime {
        time_zone_minutes: 0,
        year: year as u16,
        month: month as u8,
        day_of_week: day_of_week as u8,
        day: day as u8,
        hour: hour as u8,
        minute: minute as u8,
        second: second as u8,
    })
}

/// Points in a pixel: there are 72 to the inch in a PDF, and 96 pixels in CSS.
const POINTS: f32 = 72. / 96.;

/// The resolution for what has to become pixels, at least `density` of them to
/// one of the layout. Skia makes pages a whole number of these pixels large, so
/// one is chosen that hardly makes them any larger.
fn resolution(pages: &[Page], density: f32) -> f32 {
    const ENOUGH: f64 = 0.01;
    let mut sizes: Vec<_> = pages.iter().map(size).collect();
    sizes.dedup();
    let density = f64::from(density);
    let excess = |density: f64| {
        let sides = sizes.iter().flat_map(|(width, height)| [*width, *height]);
        let excess = sides.map(|side| {
            let pixels = f64::from(side) * density;
            ((pixels - 1e-3).ceil() - pixels).max(0.) / density
        });
        excess.fold(0f64, f64::max)
    };
    // The longest side has the most to choose from.
    let sides = sizes.iter().flat_map(|(width, height)| [*width, *height]);
    let longest = f64::from(sides.fold(1f32, f32::max));
    let first = (longest * density).ceil();
    let whole = (0..1000).map(|more| (first + f64::from(more)) / longest);
    // Small pages have few to choose from, but more pixels cost them little.
    const SMALL: f64 = 2000.;
    let whole = whole.take_while(|other| *other <= density * 2. || longest * other <= SMALL);
    let mut best = (excess(density), density);
    for density in whole {
        if best.0 <= ENOUGH {
            break;
        }
        let excess = excess(density);
        if excess < best.0 {
            best = (excess, density);
        }
    }
    best.1 as f32
}

/// Skia has no pages without a size. Images are at least a pixel as well.
fn size(page: &Page) -> (f32, f32) {
    (page.width.max(1.), page.height.max(1.))
}

/// Put pages together. `options` is JSON, or empty for none.
pub fn to_pdf(pages: &[Page], options: &str) -> Result<Vec<u8>> {
    let options: Value = match options {
        "" => Value::Null,
        text => serde_json::from_str(text).map_err(|e| format!("Invalid PDF options: {e}"))?,
    };
    let text = |key: &str| options[key].as_str().unwrap_or("").to_string();
    let number = |key: &str| options[key].as_f64();
    let bookmarks = options["bookmarks"] == true;
    let density = resolution(pages, number("density").unwrap_or(1.) as f32);
    let metadata = pdf::Metadata {
        title: text("title"),
        author: text("author"),
        subject: text("subject"),
        keywords: text("keywords"),
        lang: text("lang"),
        creation: date(&options["created"]),
        modified: date(&options["modified"]),
        pdf_a: options["pdfA"] == true,
        // Above 100, images keep all of their pixels.
        encoding_quality: number("quality").map(|quality| quality as i32),
        raster_dpi: Some(96. * density),
        structure_element_tree_root: options["tags"]
            .is_object()
            .then(|| element(&options["tags"])),
        outline: match bookmarks {
            true => pdf::Outline::StructureElementHeaders,
            false => pdf::Outline::None,
        },
        ..Default::default()
    };
    let mut out = Vec::new();
    let mut document = pdf::new_document(&mut out, Some(&metadata));
    for page in pages {
        // Slightly less than whole pixels, or they could be rounded up.
        let side = |side: f32| (side - 1e-3 / density) * POINTS;
        let (width, height) = size(page);
        let size = (side(width), side(height));
        let mut open = document.begin_page(size, None);
        open.canvas()
            .scale((POINTS, POINTS))
            .draw_picture(&page.drawing.picture, None, None);
        document = open.end_page();
    }
    document.close();
    Ok(out)
}
