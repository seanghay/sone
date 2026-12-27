//! Registered fonts, shaping and the caches behind them.
//!
//! All shaping goes through SkParagraph, for Khmer clusters, Arabic joining and
//! per-glyph font fallback. A run is shaped once, unwrapped; the line breaker
//! then works from the cumulative advances.
use std::{
    collections::{HashMap, HashSet},
    rc::Rc,
};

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

use super::{look::Look, range::Ranges, vertical::Heights};
use crate::{
    doc::FontSpec,
    error::Result,
    paint::pdf::Run,
    text::breaks::{self, Breaks, Rules},
};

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
}

/// A shaped run.
pub struct Shape {
    /// Cumulative advance at each byte offset.
    advances: Vec<f32>,
    /// Empty when only SkParagraph can draw the text, as with right-to-left.
    glyphs: Vec<Glyphs>,
    /// Length without trailing spaces, which have no glyphs.
    visible: usize,
    /// Where each letter begins that can be moved apart from the one before it,
    /// spaces included. Empty if the letters are joined.
    letters: Vec<u32>,
    letter_spacing: f32,
    /// Of the tallest font it has letters of, which can be a later one of the
    /// family names.
    ascent: f32,
    descent: f32,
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
            letters: Vec::new(),
            letter_spacing: 0.,
            ascent: 0.,
            descent: 0.,
        }
    }

    /// Ascent and descent, made larger if a font of the letters needs it.
    pub fn fit(&self, (ascent, descent): (f32, f32)) -> (f32, f32) {
        (ascent.max(self.ascent), descent.max(self.descent))
    }

    /// How many letters a part has, if they can be moved apart. What looks like
    /// one, such as a ligature or a Khmer syllable, counts as one.
    pub fn letters(&self, start: usize, end: usize) -> Option<usize> {
        if self.letters.is_empty() {
            return None;
        }
        if start < self.visible && self.origin((start, end), (0., 0.)).is_none() {
            return None;
        }
        let before = |at: usize| self.letters.partition_point(|s| (*s as usize) < at);
        Some(before(end) - before(start))
    }

    fn ids(&self) -> impl Iterator<Item = (GlyphId, u32)> + '_ {
        let runs = self.glyphs.iter();
        runs.flat_map(|run| run.ids.iter().copied().zip(run.starts.iter().copied()))
    }

    /// Something that glyphs are found for when it is drawn.
    pub fn advancing(advances: Vec<f32>) -> Self {
        Self {
            advances,
            ..Self::blank("", 0.)
        }
    }

    pub fn advances(&self) -> &[f32] {
        &self.advances
    }

    /// Draw part of the text from `at` on, a place on the baseline, without
    /// shaping it again. Returns false if it cannot be cut out of the whole.
    pub fn paint(
        &self,
        canvas: &Canvas,
        (start, end): (usize, usize),
        at: (f32, f32),
        paint: &Paint,
    ) -> bool {
        let Some(origin) = self.origin((start, end), at) else {
            return false;
        };
        for (run, from, to) in self.parts(start, end) {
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

    /// The same glyphs, to write with their text to a PDF. Each letter is `apart`
    /// further from the one before it.
    pub fn runs(
        &self,
        (start, end): (usize, usize),
        at: (f32, f32),
        apart: f32,
    ) -> Option<Vec<Run>> {
        let origin = self.origin((start, end), at)?;
        let first = self.letters.partition_point(|s| (*s as usize) < start);
        let moved = |(at, start): (&Point, &u32)| {
            let letters = self.letters.partition_point(|s| s <= start);
            let before = letters.saturating_sub(first + 1);
            Point::new(at.x + apart * before as f32, at.y)
        };
        let run = |(run, from, to): (&Glyphs, usize, usize)| Run {
            font: run.font.clone(),
            ids: run.ids[from..to].to_vec(),
            positions: match apart == 0. {
                true => run.positions[from..to].to_vec(),
                false => {
                    let glyphs = run.positions[from..to].iter().zip(&run.starts[from..to]);
                    glyphs.map(moved).collect()
                }
            },
            starts: run.starts[from..to]
                .iter()
                .map(|s| s - start as u32)
                .collect(),
            origin,
            upright: false,
        };
        Some(self.parts(start, end).map(run).collect())
    }

    /// The glyphs of a part of the text.
    fn parts(&self, start: usize, end: usize) -> impl Iterator<Item = (&Glyphs, usize, usize)> {
        let end = end.min(self.visible);
        self.glyphs.iter().filter_map(move |run| {
            let from = run.starts.partition_point(|s| (*s as usize) < start);
            let to = run.starts.partition_point(|s| (*s as usize) < end);
            (from < to).then_some((run, from, to))
        })
    }

    /// Where the glyphs of a part are drawn from, if it begins at `at`. `None` if
    /// it cannot be cut out of the whole.
    fn origin(&self, (start, end): (usize, usize), at: (f32, f32)) -> Option<Point> {
        let end = end.min(self.visible);
        if self.glyphs.is_empty() || start >= end {
            return None;
        }
        // A ligature, or any other cluster, must not be cut in half.
        let boundary = |at: usize| {
            at == self.visible
                || self
                    .glyphs
                    .iter()
                    .any(|run| run.starts.binary_search(&(at as u32)).is_ok())
        };
        if !boundary(start) || !boundary(end) {
            return None;
        }
        // Half of the letter spacing goes in front of each letter.
        let lead = if start > 0 {
            self.letter_spacing / 2.
        } else {
            0.
        };
        let x = at.0 - self.advances[start] + lead;
        Some(Point::new(x, at.1))
    }

    pub fn width(&self, start: usize, end: usize) -> f32 {
        // Skia's own widths have two decimals. Without the same rounding, float
        // noise such as 72.0006 would make a box a whole pixel wider.
        ((self.advances[end] - self.advances[start]) * 100.).round() / 100.
    }
}

/// Where Skia draws the letters of a line, from its top. It makes room for every
/// font in it, so that depends on the text.
pub fn baseline(paragraph: &mut Paragraph) -> f32 {
    let mut baseline = 0.;
    paragraph.visit(|_, run| {
        if let Some(run) = run {
            baseline = run.origin().y;
        }
    });
    baseline
}

/// The files of a font family that are for the same characters.
#[derive(Clone)]
pub struct Family {
    name: String,
    /// The characters they are for, if not all.
    range: Option<Ranges>,
    /// What Skia knows them as.
    key: String,
    faces: Vec<Typeface>,
}

/// Families in registration order: the first backs the generic names.
pub type Faces = Rc<Vec<Family>>;

pub struct Fonts {
    /// Shared with the documents laid out with them.
    faces: Faces,
    collection: Option<FontCollection>,
    shapes: Cache<Rc<Shape>>,
    /// With where their baseline is.
    paragraphs: Cache<(Rc<Paragraph>, f32)>,
    runs: Cache<Rc<Vec<Run>>>,
    metrics: HashMap<String, (f32, f32)>,
    breaks: Cache<Rc<Breaks>>,
    forms: HashMap<u32, Rc<Forms>>,
    pub(super) heights: HashMap<u32, Rc<Heights>>,
    /// What the user should know, each once: new ones, and all there were.
    notes: Vec<String>,
    noted: HashSet<String>,
    /// Characters that no font has: new ones, and all there were.
    missing: Vec<char>,
    missed: HashSet<char>,
}

/// Whether a character has no shape of its own, so that nobody misses it.
fn is_invisible(c: char) -> bool {
    c.is_control()
        || c.is_whitespace()
        || matches!(c,
            '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{17b4}'..='\u{17b5}' | '\u{180b}'..='\u{180f}'
            | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}'
            | '\u{fe00}'..='\u{fe0f}' | '\u{feff}' | '\u{e0000}'..='\u{e0fff}')
}

/// Letters of Mongolian, which hold on to each other. Those of Arabic are written
/// from right to left, and so have no glyphs in a [`Shape`].
fn is_joined(c: char) -> bool {
    matches!(c, '\u{1800}'..='\u{18af}')
}

/// A font that a text was drawn in although it has not the style asked for.
struct Unfit {
    face: Typeface,
    bold: bool,
    italic: bool,
}

/// The characters that stand for one shape of an Arabic letter, by their glyph.
pub type Forms = HashMap<GlyphId, char>;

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
            runs: Cache::new(1024),
            metrics: HashMap::new(),
            breaks: Cache::new(8192),
            forms: HashMap::new(),
            heights: HashMap::new(),
            notes: Vec::new(),
            noted: HashSet::new(),
            missing: Vec::new(),
            missed: HashSet::new(),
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
        self.runs.clear();
        self.metrics.clear();
        self.forms.clear();
        self.heights.clear();
    }

    pub fn forms(&mut self, font: &Font) -> Rc<Forms> {
        let face = font.typeface();
        // Each weight of a variable font is a face of its own.
        if self.forms.len() > 64 {
            self.forms.clear();
        }
        let forms = self.forms.entry(face.unique_id()).or_insert_with(|| {
            let forms = ('\u{fb50}'..='\u{fdff}').chain('\u{fe70}'..='\u{fefc}');
            let forms = forms.map(|form| (face.unichar_to_glyph(form as i32), form));
            Rc::new(forms.filter(|(glyph, _)| *glyph != 0).collect())
        });
        forms.clone()
    }

    /// With a `range`, the file is only used for those characters, and before the
    /// others of its family.
    pub fn register(
        &mut self,
        family: &str,
        data: Data,
        look: Look,
        range: Option<Ranges>,
    ) -> Result<()> {
        let face = no_fonts()
            .new_from_data(data, None)
            .ok_or("Failed to parse font data. Is the file a valid TTF, OTF, WOFF or WOFF2?")?;
        let mut face = look.apply(face)?;
        let mut key = family.to_string();
        if let Some(range) = &range {
            face = range.apply(&face)?;
            key += &["\u{1}", &range.key()].concat();
        }
        let families = Rc::make_mut(&mut self.faces);
        match families.iter_mut().find(|own| own.key == key) {
            Some(own) => own.faces.push(face),
            None => families.push(Family {
                name: family.into(),
                range,
                key,
                faces: vec![face],
            }),
        }
        self.forget();
        Ok(())
    }

    pub fn unregister(&mut self, family: &str) {
        Rc::make_mut(&mut self.faces).retain(|own| own.name != family);
        self.forget();
    }

    pub fn reset(&mut self) {
        self.faces = Faces::default();
        self.noted.clear();
        self.missed.clear();
        self.forget();
    }

    /// What there is to tell the user since the last time.
    pub fn notes(&mut self) -> Vec<String> {
        let mut notes = std::mem::take(&mut self.notes);
        let missing = std::mem::take(&mut self.missing);
        if !missing.is_empty() {
            let shown: Vec<_> = missing.iter().take(10).map(char::to_string).collect();
            let more = match missing.len() - shown.len() {
                0 => String::new(),
                more => format!(" and {more} more"),
            };
            notes.push(format!(
                "None of the loaded fonts has {}{more}, so an empty box is drawn instead. \
                 Sone never uses system fonts: load one that has it with Font.load().",
                shown.join(" "),
            ));
        }
        notes
    }

    /// Remember the characters of `text` that no font has.
    fn miss(&mut self, text: &str) {
        let faces = || self.faces.iter().flat_map(|family| &family.faces);
        let is_missing = |c: &char| {
            !is_invisible(*c) && faces().all(|face| face.unichar_to_glyph(*c as i32) == 0)
        };
        for c in text.chars().filter(is_missing) {
            if self.missed.insert(c) {
                self.missing.push(c);
            }
        }
    }

    fn note(&mut self, spec: &FontSpec, unfit: &Unfit) -> Result<()> {
        // A variable font is another face for each weight, of the same name.
        let is_from = |own: &Typeface| {
            own.unique_id() == unfit.face.unique_id()
                || own.family_name() == unfit.face.family_name()
        };
        let mut families = self.resolve(&spec.families)?.into_iter();
        let Some(Family { name, .. }) = families.find(|own| own.faces.iter().any(is_from)) else {
            return Ok(());
        };
        let mut notes = Vec::new();
        if unfit.bold {
            notes.push(format!(
                "\"{name}\" has no font file for weight {}, so its letters for {} are made \
                 thicker. If one of its files is that weight, say so when you load it: \
                 {{ src, weight: {0} }}.",
                spec.weight,
                *unfit.face.font_style().weight(),
            ));
        }
        if unfit.italic {
            let instead = match spec.slant {
                2 => "stay upright",
                _ => "are slanted",
            };
            notes.push(format!(
                "\"{name}\" has no italic font file, so its letters {instead} instead. If one \
                 of its files is italic, say so when you load it: {{ src, style: \"italic\" }}.",
            ));
        }
        for note in notes {
            if self.noted.insert(note.clone()) {
                self.notes.push(note);
            }
        }
        Ok(())
    }

    /// The registered families to try, in order. Those that were not asked for
    /// come last, so a Latin-only font still falls back for Khmer or Arabic.
    fn resolve(&self, requested: &[String]) -> Result<Vec<&Family>> {
        let whole = |family: &&Family| family.range.is_none();
        let first = self.faces.iter().find(whole).or(self.faces.first());
        let Some(first) = first else {
            return Err(
                "No fonts registered. Sone never uses system fonts, so every typeface \
                 must be loaded explicitly — call Font.load(name, source) before rendering."
                    .into(),
            );
        };
        // Files for some characters go before those for all, and later ones before
        // earlier ones, as in CSS.
        let of = |name: &str| {
            let own = |family: &&Family| family.name == name;
            let some = self.faces.iter().rev().filter(own).filter(|f| !whole(f));
            let all = self.faces.iter().filter(own).filter(whole);
            some.chain(all).collect::<Vec<_>>()
        };
        let known = requested.iter().flat_map(|name| match of(name) {
            none if none.is_empty() && GENERIC.contains(&name.as_str()) => of(&first.name),
            found => found,
        });
        let others = self.faces.iter().filter(whole);
        let others = others.chain(self.faces.iter().filter(|family| !whole(family)));
        let mut out: Vec<&Family> = Vec::with_capacity(self.faces.len());
        for family in known.chain(others) {
            if !out.iter().any(|own| own.key == family.key) {
                out.push(family);
            }
        }
        Ok(out)
    }

    /// The font that lines are as high as: the first, unless that one is for some
    /// characters only. As in CSS, those have to include the space.
    fn main(&self, spec: &FontSpec) -> Result<Font> {
        let families = self.resolve(&spec.families)?;
        let usual = |family: &&&Family| match &family.range {
            Some(range) => range.contains(' '),
            None => true,
        };
        let family = families.iter().find(usual).or(families.first());
        let face = family.and_then(|family| family.faces.first());
        let face = face.ok_or("Font family is not registered.")?.clone();
        Ok(Font::from_typeface(face, spec.size))
    }

    /// Ascent and descent of the first font, both positive.
    pub fn metrics(&mut self, spec: &FontSpec) -> Result<(f32, f32)> {
        if let Some(found) = self.metrics.get(&spec.key) {
            return Ok(*found);
        }
        let (_, metrics) = self.main(spec)?.metrics();
        let value = (-metrics.ascent, metrics.descent);
        self.metrics.insert(spec.key.clone(), value);
        Ok(value)
    }

    /// The height of a lowercase x.
    pub fn x_height(&self, spec: &FontSpec) -> Result<f32> {
        let (_, metrics) = self.main(spec)?.metrics();
        Ok(match metrics.x_height > 0. {
            true => metrics.x_height,
            false => spec.size / 2.,
        })
    }

    /// Whether the first font of a text has this character.
    pub fn has(&self, spec: &FontSpec, c: char) -> Result<bool> {
        Ok(self.main(spec)?.unichar_to_glyph(c as i32) != 0)
    }

    /// Whether a feature gives every letter of `text` another glyph.
    pub fn covers(&mut self, plain: &FontSpec, changed: &FontSpec, text: &str) -> Result<bool> {
        let lying = |font: &FontSpec| font.with(|font| font.vertical = false);
        let plain = self.shape(&lying(plain), text)?;
        let changed = self.shape(&lying(changed), text)?;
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

    /// Where the lines of `text` may end, cached because autofit asks at every
    /// size.
    pub fn breaks(&mut self, text: &str, rules: Rules) -> Rc<Breaks> {
        let mut key = String::with_capacity(text.len() + 2);
        key.extend(rules.key());
        key.push_str(text);
        if let Some(found) = self.breaks.get(&key) {
            return found;
        }
        let breaks = Rc::new(breaks::breaks(text, rules));
        self.breaks.insert(key, breaks.clone());
        breaks
    }

    pub fn shape(&mut self, spec: &FontSpec, text: &str) -> Result<Rc<Shape>> {
        let key = [&spec.key, "\u{1}", text].concat();
        if let Some(found) = self.shapes.get(&key) {
            return Ok(found);
        }
        let shape = Rc::new(match spec.vertical {
            true => self.standing(spec, text)?,
            false => self.advances(spec, text)?,
        });
        self.shapes.insert(key, shape.clone());
        Ok(shape)
    }

    fn advances(&mut self, spec: &FontSpec, text: &str) -> Result<Shape> {
        let mut advances = vec![0f32; text.len() + 1];
        if text.is_empty() {
            return Ok(Shape {
                advances,
                ..Shape::blank("", 0.)
            });
        }
        let mut glyphs: Vec<Glyphs> = Vec::new();
        let (mut ascent, mut descent) = (0f32, 0f32);
        // Half of the letter spacing goes in front of each letter, and widths are
        // measured from one letter to the next.
        let lead = spec.letter_spacing() / spec.scale / 2.;
        // Where the last run ended, and the start of its last cluster.
        let mut before: Option<(f32, usize)> = None;
        let mut unfit = Vec::new();
        let mut paragraph = self.build(spec, text, false, &Paint::default())?;
        paragraph.visit(|_, run| {
            let Some(run) = run else { return };
            let face = run.font().typeface();
            // Skia makes up bold and italic, but not oblique.
            let italic = run.font().skew_x() != 0.
                || (spec.slant == 2 && face.font_style().slant() == Slant::Upright);
            let bold = run.font().is_embolden();
            if bold || italic {
                unfit.push(Unfit { face, bold, italic });
            }
            let (at, starts) = (run.positions(), run.utf8_starts());
            // The "advance" is where the run ends on the line, not its width. The
            // run begins where the one before it ends: its origin leaves out the
            // letter spacing up to there.
            let width = run.advance_x() - run.origin().x;
            let begin = before.map_or(0., |(end, last)| {
                if let Some(slot) = advances.get_mut(last) {
                    *slot += lead;
                }
                end + lead - run.origin().x
            });
            let count = run.count();
            // Among text in both directions, the first on the line can be cut out of
            // a longer run, which begins before the line does.
            let begin = match before.is_none() && starts[..count].iter().all(|s| *s > 0) {
                true => (lead - run.origin().x).max(0.),
                false => begin,
            };
            let mut font = run.font().clone();
            font.set_scale_x(font.scale_x() * spec.scale);
            let (_, metrics) = font.metrics();
            let place = |p: &Point| Point::new((run.origin().x + p.x) * spec.scale, p.y);
            ascent = ascent.max(-metrics.ascent);
            descent = descent.max(metrics.descent);
            glyphs.push(Glyphs {
                font,
                ids: run.glyphs().to_vec(),
                positions: at.iter().map(place).collect(),
                starts: starts[..count].to_vec(),
            });
            let mut glyph_widths = Vec::new();
            let (mut first, mut from) = (0, begin);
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
                before = Some((run.advance_x(), starts[first] as usize));
                (first, from) = (next, to);
            }
        });

        if !text.trim().is_empty() {
            for unfit in &unfit {
                self.note(spec, unfit)?;
            }
        }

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
        let mut letters: Vec<u32> = Vec::new();
        if !glyphs.is_empty() && !text.contains(is_joined) {
            // Marks have glyphs of their own, but stay with their letter. So does
            // what the Khmer sign for it puts below another one.
            const COENG: char = '\u{17d2}';
            let whole = breaks::graphemes(text);
            let shows = |at: &u32| {
                let at = *at as usize;
                if at > 0 && (whole.binary_search(&at).is_err() || text[..at].ends_with(COENG)) {
                    return false;
                }
                let c = text[at..].chars().next();
                c.is_some_and(|c| c.is_whitespace() || !is_invisible(c))
            };
            letters.extend(
                glyphs
                    .iter()
                    .flat_map(|run| &run.starts)
                    .filter(|at| shows(at)),
            );
            letters.dedup();
            let tail = text[visible..].char_indices();
            letters.extend(tail.map(|(at, _)| (visible + at) as u32));
        }
        Ok(Shape {
            advances,
            glyphs,
            visible,
            letters,
            letter_spacing: spec.letter_spacing(),
            ascent,
            descent,
        })
    }

    /// A run ready to draw in one colour, and how far down its baseline is.
    pub fn paragraph(
        &mut self,
        spec: &FontSpec,
        text: &str,
        rtl: bool,
        color: Color4f,
    ) -> Result<(Rc<Paragraph>, f32)> {
        let Color4f { r, g, b, a } = color;
        let key = format!("{}\u{1}{rtl}\u{1}{r},{g},{b},{a}\u{1}{text}", spec.key);
        if let Some(found) = self.paragraphs.get(&key) {
            return Ok(found);
        }
        let mut paint = Paint::new(color, None);
        paint.set_anti_alias(true);
        let mut paragraph = self.build(spec, text, rtl, &paint)?;
        let baseline = baseline(&mut paragraph);
        let found = (Rc::new(paragraph), baseline);
        self.paragraphs.insert(key, found.clone());
        Ok(found)
    }

    /// The glyphs of a text on its own, drawn from (0, 0).
    pub fn runs(&mut self, spec: &FontSpec, text: &str, rtl: bool) -> Result<Rc<Vec<Run>>> {
        let key = format!("{}\u{1}{rtl}\u{1}{text}", spec.key);
        if let Some(found) = self.runs.get(&key) {
            return Ok(found);
        }
        if spec.vertical {
            let runs = Rc::new(self.standing_runs(spec, text, rtl)?);
            self.runs.insert(key, runs.clone());
            return Ok(runs);
        }
        let mut paragraph = self.build(spec, text, rtl, &Paint::default())?;
        let mut runs = Vec::new();
        paragraph.visit(|_, run| {
            let Some(run) = run else { return };
            let mut font = run.font().clone();
            font.set_scale_x(font.scale_x() * spec.scale);
            let scaled = |p: Point| Point::new(p.x * spec.scale, p.y);
            runs.push(Run {
                font,
                ids: run.glyphs().to_vec(),
                positions: run.positions().iter().copied().map(scaled).collect(),
                starts: run.utf8_starts()[..run.count()].to_vec(),
                origin: scaled(run.origin()),
                upright: false,
            });
        });
        let runs = Rc::new(runs);
        self.runs.insert(key, runs.clone());
        Ok(runs)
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
                for family in self.faces.iter() {
                    for face in &family.faces {
                        provider.register_typeface(face.clone(), Some(family.key.as_str()));
                    }
                }
                let mut collection = FontCollection::new();
                collection.set_default_font_manager(Some(provider.into()), None);
                self.collection = Some(collection.clone());
                collection
            }
        };

        let families = self.resolve(&spec.families)?;
        let families: Vec<_> = families.iter().map(|family| &family.key).collect();
        let mut style = TextStyle::new();
        style
            .set_color(Color::BLACK)
            .set_font_size(spec.size)
            .set_font_families(&families)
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
        if paragraph.unresolved_glyphs().is_some_and(|count| count > 0) {
            self.miss(text);
        }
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
            let look = Look::default();
            let data = Data::new_copy(&bytes);
            fonts.register(file, data, look, None).unwrap();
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
            // Each change of script or font begins another run.
            ("សារ៉ា ចាន់ mixed 100 ថ្ងៃ", 2., 0.),
            ("សារ៉ា ចាន់ mixed 100 ថ្ងៃ", -1., 3.),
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
        let data = Data::new_copy(b"not a font");
        let look = Look::default();
        assert!(Fonts::new().register("x", data, look, None).is_err());
    }
}
