//! Registered fonts, shaping and the caches behind them.
//!
//! All shaping goes through SkParagraph, for Khmer clusters, Arabic joining and
//! per-glyph font fallback. A run is shaped once, unwrapped; the line breaker
//! then works from the cumulative advances.
use std::{collections::HashMap, rc::Rc};

use skia_safe::{
    font_arguments::{variation_position::Coordinate, VariationPosition},
    font_style::{Slant, Weight, Width},
    textlayout::{
        FontCollection, Paragraph, ParagraphBuilder, ParagraphStyle, TextAlign, TextDirection,
        TextStyle, TypefaceFontProvider,
    },
    Canvas, Color, Color4f, Data, Font, FontArguments, FontMgr, FontStyle, FourByteTag, GlyphId,
    Paint, Point, Typeface,
};

use crate::{doc::FontSpec, error::Result, text::breaks};

/// A FreeType font manager holding no fonts. System fonts are never consulted:
/// text can only use typefaces the application registered.
pub fn no_fonts() -> FontMgr {
    FontMgr::custom_empty().unwrap_or_else(FontMgr::empty)
}

/// Families that mean "whatever is registered".
const GENERIC: [&str; 6] = [
    "sans-serif",
    "serif",
    "monospace",
    "cursive",
    "fantasy",
    "system-ui",
];

/// A bounded cache. When the young half fills up it replaces the old half, so
/// anything used recently survives without tracking the order of every hit.
struct Cache<V> {
    young: HashMap<String, V>,
    old: HashMap<String, V>,
    limit: usize,
}

impl<V: Clone> Cache<V> {
    fn new(limit: usize) -> Self {
        Self {
            young: HashMap::new(),
            old: HashMap::new(),
            limit: limit / 2,
        }
    }

    fn get(&mut self, key: &str) -> Option<V> {
        if let Some(value) = self.young.get(key) {
            return Some(value.clone());
        }
        let (key, value) = self.old.remove_entry(key)?;
        self.insert(key, value.clone());
        Some(value)
    }

    fn insert(&mut self, key: String, value: V) {
        if self.young.len() >= self.limit {
            self.old = std::mem::take(&mut self.young);
        }
        self.young.insert(key, value);
    }

    fn clear(&mut self) {
        self.young.clear();
        self.old.clear();
    }
}

/// Glyphs in one font, in order from left to right.
struct Glyphs {
    font: Font,
    ids: Vec<GlyphId>,
    /// From the start of the text, on the baseline.
    positions: Vec<Point>,
    /// Byte offset of the cluster each glyph belongs to.
    starts: Vec<u32>,
    ascent: f32,
    leading: f32,
}

/// A shaped run.
pub struct Shape {
    /// Cumulative advance at each byte offset.
    advances: Vec<f32>,
    /// Empty when only SkParagraph can draw the text, as with right-to-left.
    glyphs: Vec<Glyphs>,
    /// Length without trailing spaces, which have no glyphs.
    visible: usize,
    letter_spacing: f32,
}

impl Shape {
    /// Something of a given width that has no glyphs.
    pub fn blank(text: &str, width: f32) -> Self {
        let mut advances = vec![width; text.len() + 1];
        advances[0] = 0.;
        Self {
            advances,
            glyphs: Vec::new(),
            visible: 0,
            letter_spacing: 0.,
        }
    }

    fn ids(&self) -> impl Iterator<Item = (GlyphId, u32)> + '_ {
        let runs = self.glyphs.iter();
        runs.flat_map(|run| run.ids.iter().copied().zip(run.starts.iter().copied()))
    }

    /// Draw part of the text with its top left corner at `at`, without shaping
    /// it again. Returns false if it cannot be cut out of the whole.
    pub fn paint(
        &self,
        canvas: &Canvas,
        (start, end): (usize, usize),
        at: (f32, f32),
        paint: &Paint,
    ) -> bool {
        let end = end.min(self.visible);
        if self.glyphs.is_empty() || start >= end {
            return false;
        }
        let parts = || {
            self.glyphs.iter().filter_map(|run| {
                let from = run.starts.partition_point(|s| (*s as usize) < start);
                let to = run.starts.partition_point(|s| (*s as usize) < end);
                (from < to).then_some((run, from, to))
            })
        };
        // A ligature, or any other cluster, must not be cut in half.
        let boundary = |at: usize| {
            at == self.visible
                || self
                    .glyphs
                    .iter()
                    .any(|run| run.starts.binary_search(&(at as u32)).is_ok())
        };
        if !boundary(start) || !boundary(end) {
            return false;
        }
        // SkParagraph puts the baseline at a whole pixel.
        let ascent = parts().fold(0f32, |ascent, (run, ..)| ascent.max(run.ascent));
        let leading = parts().fold(0f32, |leading, (run, ..)| leading.max(run.leading));
        let baseline = (leading / 2. + ascent + 0.5).floor();
        // Half of the letter spacing goes in front of each letter.
        let lead = if start > 0 {
            self.letter_spacing / 2.
        } else {
            0.
        };
        let origin = (at.0 - self.advances[start] + lead, at.1 + baseline);
        for (run, from, to) in parts() {
            canvas.draw_glyphs_at(
                &run.ids[from..to],
                &run.positions[from..to],
                origin,
                &run.font,
                paint,
            );
        }
        true
    }

    pub fn width(&self, start: usize, end: usize) -> f32 {
        // Skia's own widths have two decimals. Without the same rounding, float
        // noise such as 72.0006 would make a box a whole pixel wider.
        ((self.advances[end] - self.advances[start]) * 100.).round() / 100.
    }
}

/// Families in registration order: the first backs the generic names.
pub type Faces = Rc<Vec<(String, Vec<Typeface>)>>;

pub struct Fonts {
    /// Shared with the documents laid out with them.
    faces: Faces,
    collection: Option<FontCollection>,
    shapes: Cache<Rc<Shape>>,
    paragraphs: Cache<Rc<Paragraph>>,
    metrics: HashMap<String, (f32, f32)>,
    words: Cache<Rc<Vec<usize>>>,
}

impl Fonts {
    pub fn new() -> Self {
        Self::with(Faces::default())
    }

    pub fn with(faces: Faces) -> Self {
        Self {
            faces,
            collection: None,
            shapes: Cache::new(8192),
            paragraphs: Cache::new(1024),
            metrics: HashMap::new(),
            words: Cache::new(8192),
        }
    }

    pub fn faces(&self) -> &Faces {
        &self.faces
    }

    /// Empty every cache that depends on the fonts.
    pub fn forget(&mut self) {
        self.collection = None;
        self.shapes.clear();
        self.paragraphs.clear();
        self.metrics.clear();
    }

    /// False when the data is not a TTF, OTF, WOFF or WOFF2.
    pub fn register(&mut self, family: &str, data: Data) -> bool {
        let Some(face) = no_fonts().new_from_data(data, None) else {
            return false;
        };
        let families = Rc::make_mut(&mut self.faces);
        match families.iter_mut().find(|(name, _)| name == family) {
            Some((_, faces)) => faces.push(face),
            None => families.push((family.into(), vec![face])),
        }
        self.forget();
        true
    }

    pub fn unregister(&mut self, family: &str) {
        Rc::make_mut(&mut self.faces).retain(|(name, _)| name != family);
        self.forget();
    }

    pub fn reset(&mut self) {
        self.faces = Faces::default();
        self.forget();
    }

    /// The registered families to try, in order. Those that were not asked for
    /// come last, so a Latin-only font still falls back for Khmer or Arabic.
    fn resolve(&self, requested: &[String]) -> Result<Vec<&str>> {
        let Some((first, _)) = self.faces.first() else {
            return Err(
                "No fonts registered. Sone never uses system fonts, so every typeface \
                 must be loaded explicitly — call Font.load(name, source) before rendering."
                    .into(),
            );
        };
        let mut out: Vec<&str> = Vec::with_capacity(self.faces.len());
        let known = requested.iter().filter_map(|name| {
            if let Some((name, _)) = self.faces.iter().find(|(known, _)| known == name) {
                return Some(name);
            }
            GENERIC.contains(&name.as_str()).then_some(first)
        });
        for name in known.chain(self.faces.iter().map(|(name, _)| name)) {
            if !out.contains(&name.as_str()) {
                out.push(name);
            }
        }
        Ok(out)
    }

    /// Ascent and descent, both positive. They come from the font rather than
    /// the glyphs, so line heights do not depend on what a line contains.
    pub fn metrics(&mut self, spec: &FontSpec) -> Result<(f32, f32)> {
        if let Some(found) = self.metrics.get(&spec.key) {
            return Ok(*found);
        }
        let family = self.resolve(&spec.families)?[0];
        let faces = self.faces.iter().find(|(name, _)| name == family);
        let face = faces.and_then(|(_, faces)| faces.first());
        let face = face.ok_or("Font family is not registered.")?.clone();
        let (_, metrics) = Font::from_typeface(face, spec.size).metrics();
        let value = (-metrics.ascent, metrics.descent);
        self.metrics.insert(spec.key.clone(), value);
        Ok(value)
    }

    /// The height of a lowercase x.
    pub fn x_height(&self, spec: &FontSpec) -> Result<f32> {
        let family = self.resolve(&spec.families)?[0];
        let faces = self.faces.iter().find(|(name, _)| name == family);
        let face = faces.and_then(|(_, faces)| faces.first());
        let face = face.ok_or("Font family is not registered.")?.clone();
        let (_, metrics) = Font::from_typeface(face, spec.size).metrics();
        Ok(match metrics.x_height > 0. {
            true => metrics.x_height,
            false => spec.size / 2.,
        })
    }

    /// Whether a feature gives every letter of `text` another glyph.
    pub fn covers(&mut self, plain: &FontSpec, changed: &FontSpec, text: &str) -> Result<bool> {
        let (plain, changed) = (self.shape(plain, text)?, self.shape(changed, text)?);
        let blank = |start: u32| {
            let rest = text.get(start as usize..);
            rest.is_some_and(|rest| rest.starts_with(char::is_whitespace))
        };
        let mut found = false;
        let mut same = plain.ids().zip(changed.ids()).filter(|((_, at), _)| {
            found = true;
            !blank(*at)
        });
        let same = same.any(|((a, _), (b, _))| a == b);
        Ok(found && !same && plain.ids().count() == changed.ids().count())
    }

    /// Where `text` may break, cached because autofit asks at every size.
    pub fn words(&mut self, text: &str) -> Rc<Vec<usize>> {
        if let Some(found) = self.words.get(text) {
            return found;
        }
        let words = Rc::new(breaks::words(text));
        self.words.insert(text.into(), words.clone());
        words
    }

    pub fn shape(&mut self, spec: &FontSpec, text: &str) -> Result<Rc<Shape>> {
        let key = [&spec.key, "\u{1}", text].concat();
        if let Some(found) = self.shapes.get(&key) {
            return Ok(found);
        }
        let shape = Rc::new(self.advances(spec, text)?);
        self.shapes.insert(key, shape.clone());
        Ok(shape)
    }

    fn advances(&mut self, spec: &FontSpec, text: &str) -> Result<Shape> {
        let mut advances = vec![0f32; text.len() + 1];
        if text.is_empty() {
            return Ok(Shape {
                advances,
                glyphs: Vec::new(),
                visible: 0,
                letter_spacing: 0.,
            });
        }
        let mut glyphs: Vec<Glyphs> = Vec::new();
        let mut paragraph = self.build(spec, text, false, &Paint::default())?;
        paragraph.visit(|_, run| {
            let Some(run) = run else { return };
            let (at, starts) = (run.positions(), run.utf8_starts());
            // The "advance" is where the run ends on the line, not its width.
            let width = run.advance_x() - run.origin().x;
            let count = run.count();
            let mut font = run.font().clone();
            font.set_scale_x(font.scale_x() * spec.scale);
            let (_, metrics) = font.metrics();
            let place = |p: &Point| Point::new((run.origin().x + p.x) * spec.scale, p.y);
            glyphs.push(Glyphs {
                ascent: -metrics.ascent,
                leading: metrics.leading,
                font,
                ids: run.glyphs().to_vec(),
                positions: at.iter().map(place).collect(),
                starts: starts[..count].to_vec(),
            });
            let mut glyph_widths = Vec::new();
            let (mut first, mut from) = (0, 0.);
            while first < count {
                // The glyphs of one cluster share its byte offset.
                let next = (first + 1..count)
                    .find(|&i| starts[i] != starts[first])
                    .unwrap_or(count);
                let to = if next == count {
                    width
                } else {
                    let after = (next + 1..count)
                        .find(|&i| starts[i] != starts[next])
                        .unwrap_or(count);
                    let mut base = next;
                    if after > next + 1 {
                        // Marks are shifted from where the cluster starts, and
                        // come first in right-to-left text. They have no width.
                        if glyph_widths.is_empty() {
                            glyph_widths.resize(count, 0.);
                            run.font().get_widths(run.glyphs(), &mut glyph_widths);
                        }
                        base = (next..after)
                            .find(|&i| glyph_widths[i] > 0.)
                            .unwrap_or(next);
                    }
                    at[base].x
                };
                if let Some(slot) = advances.get_mut(starts[first] as usize) {
                    *slot += to - from;
                }
                (first, from) = (next, to);
            }
        });

        // The visitor leaves out trailing spaces, which wrapping still needs.
        let visible = text.trim_end().len();
        if visible < text.len() {
            let whole = paragraph.max_intrinsic_width();
            let seen: f32 = advances[..visible].iter().sum();
            let tail = text.len() - visible;
            advances[visible..].fill(0.);
            let share = (whole - seen).max(0.) / text[visible..].chars().count() as f32;
            for (at, _) in text[visible..].char_indices() {
                debug_assert!(at < tail);
                advances[visible + at] = share;
            }
        }

        let mut total = 0.;
        for slot in &mut advances {
            total += std::mem::replace(slot, total * spec.scale);
        }
        let starts = glyphs.iter().flat_map(|run| &run.starts);
        if !starts.is_sorted() {
            glyphs.clear();
        }
        Ok(Shape {
            advances,
            glyphs,
            visible,
            letter_spacing: spec.letter_spacing(),
        })
    }

    /// A run ready to draw in one colour.
    pub fn paragraph(
        &mut self,
        spec: &FontSpec,
        text: &str,
        rtl: bool,
        color: Color4f,
    ) -> Result<Rc<Paragraph>> {
        let Color4f { r, g, b, a } = color;
        let key = format!("{}\u{1}{rtl}\u{1}{r},{g},{b},{a}\u{1}{text}", spec.key);
        if let Some(found) = self.paragraphs.get(&key) {
            return Ok(found);
        }
        let mut paint = Paint::new(color, None);
        paint.set_anti_alias(true);
        let paragraph = Rc::new(self.build(spec, text, rtl, &paint)?);
        self.paragraphs.insert(key, paragraph.clone());
        Ok(paragraph)
    }

    /// Shape one unwrapped run. It is `spec.scale` times too wide, as Skia
    /// cannot scale the glyphs of a paragraph: that is up to the caller.
    pub fn build(
        &mut self,
        spec: &FontSpec,
        text: &str,
        rtl: bool,
        paint: &Paint,
    ) -> Result<Paragraph> {
        let collection = match &self.collection {
            Some(collection) => collection.clone(),
            None => {
                let mut provider = TypefaceFontProvider::new();
                for (family, faces) in self.faces.iter() {
                    for face in faces {
                        provider.register_typeface(face.clone(), Some(family.as_str()));
                    }
                }
                let mut collection = FontCollection::new();
                collection.set_default_font_manager(Some(provider.into()), None);
                self.collection = Some(collection.clone());
                collection
            }
        };

        let mut style = TextStyle::new();
        style
            .set_color(Color::BLACK)
            .set_font_size(spec.size)
            .set_font_families(&self.resolve(&spec.families)?)
            .set_letter_spacing(spec.letter_spacing() / spec.scale)
            .set_word_spacing(spec.word_spacing / spec.scale)
            .set_font_style(FontStyle::new(
                Weight::from(spec.weight as i32),
                Width::NORMAL,
                match spec.slant {
                    1 => Slant::Italic,
                    2 => Slant::Oblique,
                    _ => Slant::Upright,
                },
            ));
        // Static faces ignore the axis; variable ones need it set explicitly.
        let weight =
            (!spec.axes.iter().any(|(tag, _)| tag == b"wght")).then_some((*b"wght", spec.weight));
        let axes: Vec<_> = weight
            .iter()
            .chain(&spec.axes)
            .map(|&(tag, value)| Coordinate {
                axis: FourByteTag::from(u32::from_be_bytes(tag)),
                value,
            })
            .collect();
        style.set_font_arguments(
            &FontArguments::new()
                .set_variation_design_position(VariationPosition { coordinates: &axes }),
        );
        for (tag, value) in &spec.features {
            style.add_font_feature(String::from_utf8_lossy(tag), *value);
        }
        style.set_foreground_paint(paint);

        let mut paragraph_style = ParagraphStyle::new();
        paragraph_style
            // Always left, even for RTL: the run is placed by its left edge.
            .set_text_align(TextAlign::Left)
            .set_text_direction(if rtl {
                TextDirection::RTL
            } else {
                TextDirection::LTR
            })
            .set_text_style(&style);

        let mut builder = ParagraphBuilder::new(&paragraph_style, collection);
        builder.push_style(&style);
        builder.add_text(text);
        let mut paragraph = builder.build();
        // Large enough never to wrap, small enough to stay exact as a float.
        paragraph.layout(1e7);
        Ok(paragraph)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::Tracking;

    fn fonts() -> Fonts {
        let mut fonts = Fonts::new();
        for file in ["GeistMono-Regular", "NotoSansKhmer", "NotoSansArabic"] {
            let bytes = std::fs::read(format!("../../test/fixtures/fonts/{file}.ttf")).unwrap();
            assert!(fonts.register(file, Data::new_copy(&bytes)));
        }
        fonts
    }

    #[test]
    fn advances_add_up_to_the_width() {
        let mut fonts = fonts();
        for (text, letters, words) in [
            ("plain text", 0., 0.),
            ("spaced  out ", 2., 5.),
            ("السعر: 100 دولار", 0., 0.),
            ("សារ៉ា ចាន់ mixed", 0., 0.),
            ("باللون", 0., 0.),
            ("النص المميز باللون", 1., 0.),
        ] {
            let family = vec!["NotoSansArabic".into()];
            let spec = FontSpec::new(family, 20.).with(|font| {
                font.tracking = Tracking::Px(letters);
                font.word_spacing = words;
            });
            let whole = fonts
                .build(&spec, text, false, &Paint::default())
                .unwrap()
                .max_intrinsic_width();
            let sum = fonts.shape(&spec, text).unwrap().width(0, text.len());
            assert!((whole - sum).abs() < 0.05, "{text}: {whole} {sum}");
        }
    }

    #[test]
    fn rejects_what_is_not_a_font() {
        assert!(!Fonts::new().register("x", Data::new_copy(b"not a font")));
    }
}
