//! Paragraph layout: line breaking, alignment, tabs and truncation.
pub mod bidi;
pub mod breaks;
pub mod floats;
pub mod fonts;
pub mod look;
pub mod range;
mod vertical;

use std::rc::Rc;

use crate::{
    doc::{
        Direction, FontSpec, LineHeight, Overflow, Script, Span, Spread, Style, Tab, Text,
        TextAlign, TextOptions, Vertical, OBJECT,
    },
    error::Result,
    layout::Boxed,
    text::{
        breaks::{Breaks, Rules, Words, SOFT_HYPHEN},
        floats::{Float, Side},
        fonts::{Fonts, Shape},
    },
};

/// Slack when comparing widths, so text sized to its own width still fits after
/// a round trip through layout.
const EPSILON: f32 = 0.01;
/// How far apart tab stops are after those that are given.
const DEFAULT_TAB: f32 = 40.;
const MIN_TAB: f32 = 4.;
const SPACES: [char; 3] = [' ', '\t', '\u{3000}'];

#[derive(Clone)]
pub struct Segment {
    pub style: Rc<Style>,
    pub text: String,
    pub width: f32,
    pub ascent: f32,
    pub descent: f32,
    pub tab: bool,
    /// Text repeated across a tab gap, such as dots.
    pub leader: Option<String>,
    /// The glyphs of the text, as a range of a shaped run.
    pub shape: Option<(Rc<Shape>, usize, usize)>,
    /// How far below the baseline of the line its own is.
    pub shift: f32,
    /// A box instead of text.
    pub inline: Option<Inline>,
    pub link: i32,
    /// Where the text came from: piece, start and end.
    source: Option<(usize, usize, usize)>,
    /// The piece that a box is.
    place: Option<usize>,
    /// Whether it shows that a word goes on in the next line.
    hyphen: bool,
    /// How deep it is nested in text of other directions: from right to left if
    /// that is odd.
    pub level: u8,
    /// If its span has a direction of its own: which piece it is of, and the level
    /// of that as a whole.
    isolate: Option<(usize, u8)>,
}

impl Segment {
    pub fn height(&self) -> f32 {
        self.ascent + self.descent
    }

    /// What to draw, which for a tab is its leader.
    pub fn visible(&self) -> &str {
        self.leader.as_deref().unwrap_or(&self.text)
    }

    pub fn spaces(&self) -> usize {
        self.text.bytes().filter(|b| *b == b' ').count()
    }

    /// How many letters it has that can be moved apart, where a box is one too.
    fn letters(&self) -> Option<usize> {
        match &self.shape {
            _ if self.inline.is_some() => Some(1),
            Some((shape, start, end)) if self.level == 0 => shape.letters(*start, *end),
            _ => None,
        }
    }
}

/// How a box in text is aligned in its line, as with CSS `vertical-align`.
#[derive(Clone, Copy, PartialEq)]
pub enum Align {
    Baseline,
    Middle,
    Top,
    Bottom,
}

impl Align {
    pub fn parse(name: &str) -> Option<Self> {
        Some(match name {
            "baseline" => Self::Baseline,
            "middle" => Self::Middle,
            "top" => Self::Top,
            "bottom" => Self::Bottom,
            _ => return None,
        })
    }
}

/// A box laid out to be placed in a line, like a very large letter.
#[derive(Clone)]
pub struct Inline {
    pub boxed: Rc<Boxed>,
    align: Align,
    /// For a box that text flows around, instead of one in a line.
    float: Option<Side>,
    /// Whether it is upright in a line from top to bottom.
    vertical: bool,
}

impl Inline {
    pub fn new(boxed: Rc<Boxed>, vertical: bool) -> Result<Self> {
        let align = match boxed.node.props.str("verticalAlign") {
            Some(name) => {
                Align::parse(name).ok_or_else(|| format!("Invalid verticalAlign {name:?}."))?
            }
            None => Align::Baseline,
        };
        let float = boxed.node.props.str("float").and_then(Side::parse);
        Ok(Self {
            boxed,
            align,
            float,
            vertical,
        })
    }

    /// Along the line and across it, with the margins, which can be negative.
    fn size(&self) -> (f32, f32) {
        let Boxed {
            width,
            height,
            margin,
            ..
        } = &*self.boxed;
        let width = (width + margin.left + margin.right).max(0.);
        let height = (height + margin.top + margin.bottom).max(0.);
        match self.vertical {
            true => (height, width),
            false => (width, height),
        }
    }

    /// How much of it is above the baseline, if that can be told without the
    /// rest of the line.
    fn ascent(&self, x_height: f32) -> f32 {
        let (_, height) = self.size();
        match self.align {
            _ if self.vertical => height / 2.,
            Align::Middle => (height + x_height) / 2.,
            _ => baseline(&self.boxed).map_or(height, |at| at + self.boxed.margin.top),
        }
    }
}

/// Where the first line of text in a box has its baseline.
pub fn baseline(boxed: &Boxed) -> Option<f32> {
    let upright = |text: &&Text| text.options.orientation == 0 && text.options.vertical.is_none();
    if let (Some(layout), Some(_)) = (&boxed.text, boxed.node.text.as_ref().filter(upright)) {
        let mut paragraphs = layout.flow.paragraphs.iter();
        let line = paragraphs.find_map(|p| p.lines.iter().find(|line| line.height > 0.))?;
        return Some(boxed.border.top + boxed.padding.top + line.baseline);
    }
    let mut children = boxed.children.iter();
    children.find_map(|child| Some(child.y + baseline(child)?))
}

#[derive(Clone, Default)]
pub struct Line {
    pub baseline: f32,
    pub width: f32,
    pub height: f32,
    /// The side it is at, or whether it goes from one to the other.
    align: TextAlign,
    /// Spaces that justification may widen.
    pub spaces: usize,
    /// Gaps between letters that it widens instead.
    pub gaps: usize,
    /// Whether it ended with spaces before they were taken off.
    pub trimmed: bool,
    /// What floats take of its width on either side.
    pub taken: (f32, f32),
    /// How much of its height is there to get past a float.
    pub skip: f32,
    /// What is above and below the baseline of every line, if they are a given
    /// distance apart.
    fixed: Option<(f32, f32)>,
    pub segments: Vec<Segment>,
}

#[derive(Clone)]
pub struct Paragraph {
    pub width: f32,
    pub height: f32,
    pub lines: Vec<Line>,
    pub rtl: bool,
    pub space_before: f32,
    /// Whether text was left out to stay within a line limit or width.
    pub truncated: bool,
    /// How many lines of it are in the columns before.
    pub first: usize,
}

/// Laid out text.
#[derive(Clone, Default)]
pub struct Flow {
    pub paragraphs: Vec<Paragraph>,
    pub floats: Vec<Float>,
}

impl Flow {
    /// Width and height, with the space between paragraphs.
    pub fn size(&self) -> (f32, f32) {
        let Self { paragraphs, floats } = self;
        let width = paragraphs.iter().fold(0f32, |w, p| w.max(p.width));
        let height: f32 = paragraphs.iter().map(|p| p.space_before + p.height).sum();
        let edges = floats.iter().map(|f| (f.inset + f.width, f.bottom()));
        edges.fold((width, height.max(0.)), |(w, h), (right, bottom)| {
            (w.max(right), h.max(bottom))
        })
    }
}

/// A span's text within one paragraph, shaped as a whole.
struct Piece<'a> {
    style: Rc<Style>,
    text: &'a str,
    shape: Rc<Shape>,
    ascent: f32,
    descent: f32,
    shift: f32,
    inline: Option<Inline>,
    link: i32,
    /// Where the lines of the paragraph can end, and where in it this begins.
    breaks: Rc<Breaks>,
    from: usize,
    /// Whether it cannot begin a line.
    stays: bool,
    /// Whether it cannot even if nothing else fits, as it follows a space in text
    /// that does not wrap, or is a mark on the letter before it.
    glued: bool,
    /// The distance between its tab stops, if it has tabs.
    tab: f32,
}

impl Piece<'_> {
    fn floats(&self) -> bool {
        self.inline.as_ref().is_some_and(|i| i.float.is_some())
    }

    /// The text to find breaks in, where a float is not in the way.
    fn seen(&self) -> &str {
        match self.floats() {
            true => "",
            false => self.text,
        }
    }

    /// Where lines can end in it.
    fn ends(&self, finer: bool) -> impl Iterator<Item = usize> + '_ {
        let all = match finer {
            _ if self.style.nowrap || self.inline.is_some() => &[],
            true => self.breaks.finer.as_slice(),
            false => self.breaks.at.as_slice(),
        };
        let first = all.partition_point(|at| *at <= self.from);
        let last = all.partition_point(|at| *at < self.from + self.text.len());
        all[first..last.max(first)].iter().map(|at| at - self.from)
    }
}

/// Find where the lines of a paragraph can end, whatever spans it consists of.
fn break_across(fonts: &mut Fonts, pieces: &mut [Piece], rules: Rules) {
    let breaks = match pieces {
        [piece] => fonts.breaks(piece.seen(), rules),
        _ => {
            const SEAM: char = '\u{200b}';
            let mut text = String::new();
            let mut seams = Vec::new();
            for seen in pieces.iter().map(Piece::seen) {
                let around = text.chars().next_back().zip(seen.chars().next());
                let usual = rules.words == Words::Normal;
                if usual && around.is_some_and(|(before, after)| breaks::is_seam(before, after)) {
                    text.push(SEAM);
                    seams.push(text.len());
                }
                text.push_str(seen);
            }
            let found = fonts.breaks(&text, rules);
            let place = |at: &usize| {
                let before = seams.partition_point(|seam| seam <= at);
                at - before * SEAM.len_utf8()
            };
            match seams.is_empty() {
                true => found,
                false => Rc::new(Breaks {
                    at: found.at.iter().map(place).collect(),
                    finer: found.finer.iter().map(place).collect(),
                }),
            }
        }
    };
    let mut from = 0;
    let mut glued = false;
    let mut before = None;
    for piece in pieces {
        let mut letters = piece.seen().chars();
        if let (Some(before), Some(after)) = (before, letters.next()) {
            glued |= breaks::is_one_letter(before, after);
        }
        before = piece.seen().chars().next_back().or(before);
        piece.breaks = breaks.clone();
        piece.from = from;
        piece.glued = glued;
        piece.stays = from > 0
            && (glued
                || breaks.at.binary_search(&from).is_err()
                || (piece.style.nowrap && piece.text.starts_with(SPACES)));
        if !piece.seen().is_empty() {
            glued = piece.style.nowrap && piece.text.ends_with(SPACES);
        }
        from += piece.seen().len();
    }
}

/// An unbreakable stretch of text in one piece.
#[derive(Clone, Copy)]
struct Chunk {
    piece: usize,
    start: usize,
    end: usize,
    /// Whether a line cannot end before it, and whether that is so even if
    /// nothing else fits.
    stays: bool,
    glued: bool,
    /// Whether it is spaces, which are not seen at the end of a line.
    blank: bool,
    /// Whether a line that ends after it gets a hyphen.
    soft: bool,
}

/// A chunk, and an offset in its piece.
type Place = (usize, usize);

/// Where a line can end, to go back to if what follows does not fit.
struct End {
    segments: usize,
    next: Place,
    hyphen: Option<Segment>,
    floats: usize,
    waiting: usize,
}

struct Breaker<'a> {
    fonts: &'a mut Fonts,
    options: &'a TextOptions,
    pieces: Vec<Piece<'a>>,
    /// Those so far, and where this paragraph is among them.
    floats: Vec<Float>,
    top: f32,
    fixed: Option<(f32, f32)>,
}

/// First-strong direction (UBA rules P2 and P3).
fn starts_rtl<'a>(mut texts: impl Iterator<Item = &'a str>) -> bool {
    texts
        .find_map(|text| {
            text.chars()
                .find_map(|c| (bidi::is_rtl(c) || c.is_alphabetic()).then(|| bidi::is_rtl(c)))
        })
        .unwrap_or(false)
}

/// Letters without glyphs of their own above or below the line are the usual
/// ones, this much smaller and moved by a share of the font size.
const SCRIPT_SIZE: f32 = 0.65;
const RAISED: f32 = 0.35;
const LOWERED: f32 = 0.15;

/// Ascent and descent. Vertical lines have their baseline in the middle.
fn metrics(fonts: &mut Fonts, font: &FontSpec) -> Result<(f32, f32)> {
    let (ascent, descent) = fonts.metrics(font)?;
    let half = (ascent + descent) / 2.;
    Ok(match font.vertical {
        true => (half, half),
        false => (ascent, descent),
    })
}

/// The style to draw superscript or subscript with, and how far to move it down.
fn scripted(fonts: &mut Fonts, style: Rc<Style>, text: &str) -> Result<(Rc<Style>, f32)> {
    let tags: &[&[u8; 4]] = match style.script {
        None => return Ok((style, 0.)),
        Some(Script::Super) => &[b"sups"],
        Some(Script::Sub) => &[b"subs", b"sinf"],
    };
    for tag in tags {
        let font = style.font.with(|font| font.features.push((**tag, 1)));
        if fonts.covers(&style.font, &font, text)? {
            let style = Style {
                font,
                ..(*style).clone()
            };
            return Ok((Rc::new(style), 0.));
        }
    }
    let size = style.font.size;
    let small = style.resized(size * SCRIPT_SIZE, style.font.scale);
    let mut shift = match style.script {
        Some(Script::Super) => -RAISED * size,
        _ => LOWERED * size,
    };
    if style.font.vertical {
        // That is from baseline to baseline, not from middle to middle.
        let (ascent, descent) = fonts.metrics(&style.font)?;
        shift += (1. - SCRIPT_SIZE) * (ascent - descent) / 2.;
    }
    Ok((Rc::new(small), shift))
}

/// What a hyphen costs in a paragraph with even gaps: as much as a line that ends
/// a tenth of its width early.
const HYPHENATED: f32 = 1000.;

/// The `max_width` that puts each word on a line of its own.
pub const WORDS: f32 = f32::NEG_INFINITY;

/// Lay out a text node at `max_width`; NaN or infinity never wraps. `base`
/// styles bare strings, separately from the node so autofit can resize it, and
/// `condense` scales the width of the spans to match. `boxes` are those among
/// the text, in order.
pub fn layout(
    fonts: &mut Fonts,
    text: &Text,
    base: &Rc<Style>,
    condense: f32,
    max_width: f32,
    boxes: &[Inline],
) -> Result<Flow> {
    let options = &text.options;
    let mut boxes = boxes.iter();
    let mut blocks: Vec<Vec<(Rc<Style>, &Span, &str, Option<Inline>)>> = vec![Vec::new()];
    for span in &text.spans {
        let style = match &span.style {
            Some(style) if condense != 1. => {
                let font = &style.font;
                &Rc::new(style.resized(font.size, font.scale * condense))
            }
            Some(style) => style,
            None => base,
        };
        if span.inline.is_some() {
            let inline = boxes.next().cloned();
            let block = blocks.last_mut().unwrap();
            block.push((style.clone(), span, OBJECT, inline));
            continue;
        }
        for (index, part) in span.text.split('\n').enumerate() {
            if index > 0 {
                blocks.push(Vec::new());
            }
            blocks
                .last_mut()
                .unwrap()
                .push((style.clone(), span, part, None));
        }
    }

    let fixed = match options.line_height {
        Some(LineHeight::Pixels(pixels)) => {
            let (ascent, descent) = metrics(fonts, &base.font)?;
            let leading = (pixels - ascent - descent) / 2.;
            Some((leading + ascent, leading + descent))
        }
        _ => None,
    };
    let rtl = match options.direction {
        Direction::Ltr => false,
        Direction::Rtl => true,
        Direction::Auto => starts_rtl(text.spans.iter().map(|s| s.text.as_str())),
    };

    let (mut floats, mut top, mut spacing) = (Vec::new(), 0., 0.);
    let last = blocks.len() - 1;
    let mut paragraphs = blocks
        .into_iter()
        .enumerate()
        .map(|(index, block)| {
            let mut pieces = Vec::with_capacity(block.len());
            for (style, span, text, inline) in block {
                if let Some(inline) = inline {
                    let (width, height) = match inline.float {
                        Some(_) => (0., 0.),
                        None => inline.size(),
                    };
                    let ascent = match inline.float {
                        Some(_) => 0.,
                        None => inline.ascent(fonts.x_height(&style.font)?),
                    };
                    pieces.push(Piece {
                        shape: Rc::new(Shape::blank(text, width)),
                        breaks: Rc::default(),
                        from: 0,
                        stays: false,
                        glued: false,
                        tab: 0.,
                        ascent,
                        descent: height - ascent,
                        shift: 0.,
                        inline: Some(inline),
                        link: span.link,
                        style,
                        text,
                    });
                    continue;
                }
                let (style, shift) = scripted(fonts, style, text)?;
                let shape = fonts.shape(&style.font, text)?;
                let mut heights = metrics(fonts, &style.font)?;
                if options.line_height.is_none() {
                    // As in CSS, a line has room for every font in it, unless its
                    // height is given.
                    heights = shape.fit(heights);
                }
                let (ascent, descent) = heights;
                let tab = match options.tab_size {
                    _ if !text.contains('\t') => 0.,
                    Tab::Pixels(pixels) => pixels,
                    Tab::Spaces(count) => count * fonts.shape(&style.font, " ")?.width(0, 1),
                };
                pieces.push(Piece {
                    shape,
                    breaks: Rc::default(),
                    from: 0,
                    stays: false,
                    glued: false,
                    tab,
                    style,
                    text,
                    ascent,
                    descent,
                    shift,
                    inline: None,
                    link: span.link,
                });
            }
            if !options.nowrap {
                break_across(fonts, &mut pieces, options.rules);
            }
            let is_plain = !rtl && pieces.iter().all(|piece| bidi::is_plain(piece.text));
            let blank = |piece: &Piece| match &piece.inline {
                Some(inline) => inline.float.is_some(),
                None => piece.text.trim_matches(SPACES).is_empty(),
            };
            let is_blank = pieces.iter().all(blank);
            let space = if is_blank { 0. } else { spacing };
            // The last line break only ends the line before it. Where paragraphs
            // have space between them, that is instead of blank lines.
            let is_empty = pieces.iter().all(|piece| piece.seen().is_empty());
            let is_none =
                is_blank && (options.paragraph_spacing > 0. || (is_empty && index == last));
            let mut breaker = Breaker {
                fonts: &mut *fonts,
                options,
                pieces,
                floats: std::mem::take(&mut floats),
                top: top + space,
                fixed,
            };
            let mut lines = breaker.lines(max_width)?;
            let truncated = breaker.truncate(&mut lines, max_width)?;
            // What makes a line without text as high as others.
            let struts = match is_none {
                true => Vec::new(),
                false => {
                    let pieces = 0..breaker.pieces.len();
                    let texts = pieces.filter(|index| breaker.pieces[*index].inline.is_none());
                    texts.map(|index| breaker.segment(index, 0, 0)).collect()
                }
            };
            if !is_plain {
                breaker.direct(&mut lines, rtl);
            }
            floats = breaker.floats;
            let paragraph = Paragraph {
                truncated,
                ..finish(lines, &struts, options, rtl)
            };
            if paragraph.height > 0. {
                top += space + paragraph.height;
                spacing = options.paragraph_spacing;
            }
            Ok(paragraph)
        })
        .collect::<Result<Vec<_>>>()?;

    // Blank lines have no height here, so they get no space either. That way one
    // or two newlines between paragraphs look the same.
    for paragraph in paragraphs.iter_mut().filter(|p| p.height > 0.).skip(1) {
        paragraph.space_before = options.paragraph_spacing;
    }
    Ok(Flow { paragraphs, floats })
}

impl Breaker<'_> {
    fn lines(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let wraps = !self.options.nowrap && max_width.is_finite();
        if max_width == WORDS && !self.options.nowrap {
            return self.words();
        }
        // Only one line after the other shows how much room each has.
        let flows = self.pieces.iter().any(Piece::floats)
            || floats::clear(&self.floats, self.top).is_some();
        if wraps && !flows && self.options.balance {
            return self.balanced(max_width);
        }
        if wraps && !flows && self.options.knuth_plass {
            if let Some(lines) = self.knuth_plass(max_width)? {
                return Ok(lines);
            }
        }
        self.greedy(max_width)
    }

    /// Fill one line after the other, next to floats or below them.
    fn greedy(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let chunks = self.chunks();
        let (mut lines, mut top) = (Vec::new(), self.top);
        let mut at = (0, 0);
        let mut kept = None;
        loop {
            if self.options.max_lines == Some(lines.len()) {
                // The floats in lines that are left out go with them.
                kept = Some(self.floats.len());
            }
            let line = self.fill(&chunks, &mut at, lines.len(), top, max_width)?;
            top += line.height;
            // Trailing spaces that wrapped leave nothing on the line they began.
            if lines.is_empty() || !line.segments.is_empty() {
                lines.push(line);
            }
            if at.0 >= chunks.len() {
                self.floats.truncate(kept.unwrap_or(usize::MAX));
                return Ok(lines);
            }
        }
    }

    /// Fill a line from `at` on. The higher the line, the more floats there can be
    /// next to it.
    fn fill(
        &mut self,
        chunks: &[Chunk],
        at: &mut Place,
        index: usize,
        start: f32,
        max_width: f32,
    ) -> Result<Line> {
        let wraps = !self.options.nowrap && max_width.is_finite();
        let (mut top, mut height, mut count) = (start, 0f32, self.floats.len());
        'line: loop {
            self.floats.truncate(count);
            let mut line = self.line(index);
            let mut next = *at;
            let mut waiting = Vec::new();
            let mut end: Option<End> = None;
            let mut hyphen = None;
            line.taken = floats::taken(&self.floats, top, top + height);
            while let Some(&chunk) = chunks.get(next.0) {
                let from = next.1.max(chunk.start);
                let after = (next.0 + 1, 0);
                let room = max_width - line.taken.0 - line.taken.1;
                let inline = self.pieces[chunk.piece].inline.clone();
                if let Some((inline, side)) = inline.and_then(|i| i.float.map(|side| (i, side))) {
                    next = after;
                    let used = self.visible(&line) + inline.size().0;
                    let fits = !wraps || used <= room + EPSILON;
                    // One that does not fit next to the text before it goes below
                    // the line, and so do those after it.
                    if line.segments.is_empty() || (fits && waiting.is_empty()) {
                        floats::add(&mut self.floats, &inline, side, top, max_width);
                        line.taken = floats::taken(&self.floats, top, top + height);
                    } else {
                        waiting.push((inline, side));
                    }
                    continue;
                }
                if wraps && !line.segments.is_empty() && !chunk.stays && !chunk.blank {
                    let hyphen = match chunks[next.0 - 1].soft {
                        true => Some(self.hyphen(chunks[next.0 - 1].piece)?),
                        false => None,
                    };
                    let used = self.visible(&line);
                    let fits = |hyphen: &Segment| used + hyphen.width <= room + EPSILON;
                    // A line that is too long already is as short as it gets.
                    if used > room + EPSILON || hyphen.as_ref().is_none_or(fits) {
                        end = Some(End {
                            segments: line.segments.len(),
                            next: (next.0, from),
                            hyphen,
                            floats: self.floats.len(),
                            waiting: waiting.len(),
                        });
                    }
                }
                let seen = from + self.trim(chunk.piece, from, chunk.end).len();
                let width = self.width(chunk.piece, from, seen, line.width);
                if !wraps || chunk.blank || line.width + width <= room + EPSILON {
                    self.push(&mut line, chunk.piece, from, chunk.end)?;
                    next = after;
                    continue;
                }
                if let Some(end) = end {
                    line.segments.truncate(end.segments);
                    self.floats.truncate(end.floats);
                    waiting.truncate(end.waiting);
                    (next, hyphen) = (end.next, end.hyphen);
                    line.taken = floats::taken(&self.floats, top, top + height);
                    break;
                }
                // Rather go below a float than cut a word. Those in this line would
                // only go down with it.
                if line.segments.is_empty() {
                    (*at, count) = (next, self.floats.len());
                }
                let below = floats::clear(&self.floats[..count], top);
                if let (Some(below), true) = (below, line.taken != (0., 0.)) {
                    (top, height) = (below, 0.);
                    continue 'line;
                }
                let first = line.segments.is_empty() || (chunk.glued && from == 0);
                // A syllable that only fits without its hyphen.
                if !first && !chunk.stays && chunks[next.0 - 1].soft {
                    let before = chunks[next.0 - 1];
                    let start = before.start.max(match next.0 - 1 == at.0 {
                        true => at.1,
                        false => 0,
                    });
                    let whole = self.pieces[before.piece].text[start..before.end].len();
                    let letters = &self.pieces[before.piece].text[start..before.end];
                    let last = breaks::graphemes(letters.trim_end_matches(SOFT_HYPHEN)).pop();
                    let pushed = line.segments.last().map_or(0, |tail| tail.text.len());
                    let divided = self.options.overflow != Overflow::Visible;
                    if let (Some(last), true, true) = (last, divided, pushed == whole) {
                        line.segments.pop();
                        self.push(&mut line, before.piece, start, start + last)?;
                        next = (next.0 - 1, start + last);
                        break;
                    }
                }
                match self.cut(chunk, from, room - line.width, line.width, first) {
                    Some(cut) => {
                        if cut > from {
                            self.push(&mut line, chunk.piece, from, cut)?;
                        }
                        next = (next.0, cut);
                        break;
                    }
                    None => {
                        self.push(&mut line, chunk.piece, from, chunk.end)?;
                        next = after;
                    }
                }
            }

            self.close(&mut line, hyphen);
            if !self.floats.is_empty() || !waiting.is_empty() {
                settle(&mut line, self.options);
                let taken = floats::taken(&self.floats, top, top + line.height);
                if line.height > height + EPSILON && taken != line.taken {
                    height = line.height;
                    continue;
                }
                for (inline, side) in waiting {
                    let top = top + line.height;
                    floats::add(&mut self.floats, &inline, side, top, max_width);
                }
                line.skip = top - start;
                line.height += line.skip;
            }
            *at = next;
            return Ok(line);
        }
    }

    /// The width of a line without the spaces at its end.
    fn visible(&self, line: &Line) -> f32 {
        if self.options.rules.every_space {
            return line.width;
        }
        let mut width = line.width;
        for tail in line.segments.iter().rev() {
            let trimmed = tail.text.trim_end_matches(SPACES).len();
            match &tail.shape {
                _ if tail.inline.is_some() => break,
                Some((shape, from, to)) if trimmed > 0 => {
                    width -= shape.width(from + trimmed, *to);
                    break;
                }
                _ => width -= tail.width,
            }
        }
        width
    }

    /// Take off the spaces that a line ends with, and add its hyphen.
    fn close(&self, line: &mut Line, hyphen: Option<Segment>) {
        let sum = |line: &Line| line.segments.iter().map(|s| s.width).sum::<f32>();
        let length = |line: &Line| line.segments.iter().map(|s| s.text.len()).sum::<usize>();
        let (width, before) = (sum(line), length(line));
        self.trim_end(&mut line.segments);
        line.trimmed = length(line) < before;
        line.segments.extend(hyphen);
        line.width += sum(line) - width;
    }

    /// What a line ends with if it does so in a word.
    fn hyphen(&mut self, piece: usize) -> Result<Segment> {
        let mut segment = self.segment(piece, 0, 0);
        let font = &segment.style.font;
        let text = match self.options.hyphen.as_deref() {
            Some(text) => text,
            None if self.fonts.has(font, '\u{2010}')? => "\u{2010}",
            None => "-",
        };
        let shape = self.fonts.shape(font, text)?;
        segment.width = shape.width(0, text.len());
        segment.text = text.into();
        segment.shape = Some((shape, 0, text.len()));
        (segment.source, segment.hyphen) = (None, true);
        Ok(segment)
    }

    fn chunks(&self) -> Vec<Chunk> {
        let mut out: Vec<Chunk> = Vec::new();
        for (index, piece) in self.pieces.iter().enumerate() {
            let mut start = 0;
            for end in piece.ends(false).chain([piece.text.len()]) {
                if end <= start {
                    continue;
                }
                let text = &piece.text[start..end];
                let blank = !self.options.rules.every_space && text.trim_matches(SPACES).is_empty();
                out.push(Chunk {
                    piece: index,
                    start,
                    end,
                    stays: start == 0 && piece.stays,
                    glued: start == 0 && piece.glued,
                    blank,
                    soft: match out.last() {
                        _ if self.options.rules.unhyphenated => false,
                        _ if self.options.rules.every_space => text.ends_with(SOFT_HYPHEN),
                        Some(before) if blank => before.soft,
                        _ => text.trim_end_matches(SPACES).ends_with(SOFT_HYPHEN),
                    },
                });
                start = end;
            }
        }
        out
    }

    /// Part of a piece without the spaces at its end, unless they stay there.
    fn trim(&self, piece: usize, start: usize, end: usize) -> &str {
        let text = &self.pieces[piece].text[start..end];
        match self.options.rules.every_space {
            true => text,
            false => text.trim_end_matches(SPACES),
        }
    }

    /// Where the tab stop after `x` is, for tabs that far apart.
    fn next_tab(&self, x: f32, apart: f32) -> f32 {
        let stops = &self.options.tab_stops;
        if let Some(stop) = stops.iter().copied().find(|s| *s > x) {
            return stop;
        }
        if !stops.is_empty() {
            return x + DEFAULT_TAB;
        }
        if apart <= 0. {
            return x;
        }
        // As in browsers, one that is very close is not used.
        let stop = ((x + EPSILON) / apart).floor() * apart + apart;
        match stop - x < apart / 16. {
            true => stop + apart,
            false => stop,
        }
    }

    /// Width of part of a piece that starts `x` into its line.
    fn width(&self, piece: usize, start: usize, end: usize, x: f32) -> f32 {
        let Piece {
            text, shape, tab, ..
        } = &self.pieces[piece];
        if !text[start..end].contains('\t') {
            return shape.width(start, end);
        }
        let (mut at, mut cursor) = (start, x);
        for part in text[start..end].split('\t') {
            if at > start {
                cursor = self.next_tab(cursor, *tab);
            }
            cursor += shape.width(at, at + part.len());
            at += part.len() + 1;
        }
        cursor - x
    }

    fn segment(&self, piece: usize, start: usize, end: usize) -> Segment {
        let source = &self.pieces[piece];
        let width = source.shape.width(start, end);
        Segment {
            style: source.style.clone(),
            text: source.text[start..end].into(),
            width,
            ascent: source.ascent,
            descent: source.descent,
            tab: false,
            leader: None,
            shape: Some((source.shape.clone(), start, end)),
            shift: source.shift,
            inline: source.inline.clone(),
            link: source.link,
            // A box is kept or left out as a whole.
            source: source.inline.is_none().then_some((piece, start, end)),
            place: source.inline.is_some().then_some(piece),
            hyphen: false,
            level: 0,
            isolate: None,
        }
    }

    fn push(&mut self, line: &mut Line, piece: usize, start: usize, end: usize) -> Result<()> {
        let Piece { text, tab, .. } = self.pieces[piece];
        let apart = tab;
        if !text[start..end].contains('\t') {
            let segment = self.segment(piece, start, end);
            line.width += segment.width;
            line.segments.push(segment);
            return Ok(());
        }
        let mut at = start;
        for part in text[start..end].split('\t') {
            if at > start {
                let mut gap = self.next_tab(line.width, apart) - line.width;
                if !self.options.tab_stops.is_empty() {
                    gap = gap.max(MIN_TAB);
                }
                let mut tab = self.segment(piece, at, at);
                (tab.tab, tab.width, tab.source) = (true, gap, None);
                tab.shape = None;
                let leader = &self.options.tab_leader;
                if !leader.is_empty() {
                    let shape = self.fonts.shape(&tab.style.font, leader)?;
                    let width = shape.width(0, leader.len());
                    if width > 0. && gap >= width {
                        tab.leader = Some(leader.repeat((gap / width) as usize));
                    }
                }
                line.width += gap;
                line.segments.push(tab);
            }
            if !part.is_empty() {
                let segment = self.segment(piece, at, at + part.len());
                line.width += segment.width;
                line.segments.push(segment);
            }
            at += part.len() + 1;
        }
        Ok(())
    }

    fn line(&self, index: usize) -> Line {
        Line {
            width: self.options.line_indent(index),
            fixed: self.fixed,
            ..Line::default()
        }
    }

    /// What cannot be divided, each on a line of its own.
    fn words(&mut self) -> Result<Vec<Line>> {
        let mut lines = Vec::new();
        let mut line = self.line(0);
        let chunks = self.chunks();
        for (index, chunk) in chunks.iter().enumerate() {
            let floats = self.pieces[chunk.piece].floats();
            if floats || (!chunk.stays && !chunk.blank && !line.segments.is_empty()) {
                let hyphen = match index > 0 && chunks[index - 1].soft {
                    true => Some(self.hyphen(chunks[index - 1].piece)?),
                    false => None,
                };
                let next = self.line(lines.len() + 1);
                let mut full = std::mem::replace(&mut line, next);
                self.close(&mut full, hyphen);
                lines.push(full);
            }
            if let (true, Some(inline)) = (floats, &self.pieces[chunk.piece].inline) {
                let mut float = self.line(lines.len());
                float.taken.0 = inline.size().0;
                lines.push(float);
                continue;
            }
            let whole = self.pieces[chunk.piece].style.nowrap;
            if self.options.overflow == Overflow::Anywhere && !whole {
                let text = self.trim(chunk.piece, chunk.start, chunk.end);
                let cuts = breaks::graphemes(text).into_iter().chain([text.len()]);
                let ends: Vec<_> = cuts.map(|at| chunk.start + at).collect();
                let mut start = chunk.start;
                for end in ends {
                    let mut letter = self.line(lines.len());
                    self.push(&mut letter, chunk.piece, start, end)?;
                    lines.push(letter);
                    start = end;
                }
                continue;
            }
            self.push(&mut line, chunk.piece, chunk.start, chunk.end)?;
        }
        self.close(&mut line, None);
        lines.push(line);
        Ok(lines)
    }

    /// Where to divide a chunk that is too long for a line: after the last word or
    /// letter that fits in `available`, but after the first at least if the line
    /// has nothing else. `None` if it stays whole.
    fn cut(&self, chunk: Chunk, from: usize, available: f32, x: f32, first: bool) -> Option<usize> {
        let piece = &self.pieces[chunk.piece];
        let fits = |at: usize| self.width(chunk.piece, from, at, x) <= available + EPSILON;
        let inside = |at: &usize| *at > from && *at < chunk.end;
        let finer = piece.ends(true).filter(inside);
        if let Some(word) = finer.take_while(|at| fits(*at)).last() {
            return Some(word);
        }
        match self.options.overflow {
            Overflow::Visible => return piece.ends(true).find(inside),
            _ if piece.style.nowrap => return (!first).then_some(from),
            _ => {}
        }
        let mut best = None;
        for at in breaks::graphemes(&piece.text[from..chunk.end]) {
            if !fits(from + at) {
                break;
            }
            best = Some(from + at);
        }
        if best.is_some() || !first {
            return best.or(Some(from));
        }
        let first = breaks::graphemes(&piece.text[from..chunk.end])
            .first()
            .copied();
        first.map(|at| from + at)
    }

    /// The narrowest width that needs no more lines than `max_width` does.
    fn balanced(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let reference = self.greedy(max_width)?;
        let target = reference.len();
        if target <= 1 {
            return Ok(reference);
        }
        let widest = |lines: &[Line]| {
            let fits = |width: &f32| *width <= max_width;
            let widths = lines.iter().map(|line| line.width).filter(fits);
            widths.fold(0f32, f32::max)
        };
        // Narrower than its longest word, it would have to be divided.
        let longest = widest(&self.words()?);
        let low = widest(&reference) / target as f32;
        let (mut low, mut high) = (low.max(longest), max_width);
        while high - low > 0.5 {
            let middle = (low + high) / 2.;
            if self.greedy(middle)?.len() <= target {
                high = middle;
            } else {
                low = middle;
            }
        }
        self.greedy(high)
    }

    /// Minimise raggedness over the whole paragraph. `None` when it does not
    /// apply: tabs, or a chunk too wide for any line.
    fn knuth_plass(&mut self, max_width: f32) -> Result<Option<Vec<Line>>> {
        let tabs = self.pieces.iter().any(|p| p.text.contains('\t'));
        if tabs || self.options.rules.every_space {
            return Ok(None);
        }
        let chunks = self.chunks();
        let count = chunks.len();
        if count == 0 {
            return Ok(None);
        }
        // Offsets along the unwrapped text of each chunk's start, and of its
        // last visible character, with a hyphen if it needs one.
        let mut starts = Vec::with_capacity(count + 1);
        let mut visible = Vec::with_capacity(count);
        let mut hyphens = Vec::with_capacity(count);
        let mut x = 0f32;
        for chunk in &chunks {
            let Chunk { start, end, .. } = *chunk;
            let hyphen = match chunk.soft {
                true => Some(self.hyphen(chunk.piece)?),
                false => None,
            };
            let trimmed = start + self.trim(chunk.piece, start, end).len();
            let shape = &self.pieces[chunk.piece].shape;
            starts.push(x);
            visible.push(x + shape.width(start, trimmed));
            hyphens.push(hyphen);
            x += shape.width(start, end);
        }

        let mut costs = vec![f32::INFINITY; count + 1];
        let mut previous = vec![usize::MAX; count + 1];
        costs[0] = 0.;
        for start in 0..count {
            if !costs[start].is_finite() {
                continue;
            }
            let indent = self.options.line_indent(start.min(1));
            let mut last = None;
            for end in start + 1..=count {
                if !chunks[end - 1].blank {
                    last = Some(end - 1);
                }
                let mut width = indent + last.map_or(0., |i| visible[i] - starts[start]);
                if width > max_width + EPSILON {
                    break;
                }
                if end < count && (chunks[end].blank || chunks[end].stays) {
                    continue;
                }
                let hyphen = hyphens[end - 1].as_ref().filter(|_| end < count);
                width += hyphen.map_or(0., |hyphen| hyphen.width);
                if width > max_width + EPSILON {
                    continue;
                }
                let ratio = (max_width - width).max(0.) / max_width.max(1.);
                let mut badness = if end == count {
                    0.
                } else {
                    (ratio * 100.).powi(3) + 1.
                };
                if hyphen.is_some() {
                    badness += HYPHENATED;
                }
                if costs[start] + badness < costs[end] {
                    costs[end] = costs[start] + badness;
                    previous[end] = start;
                }
            }
        }
        if !costs[count].is_finite() {
            return Ok(None);
        }

        let mut ranges = Vec::new();
        let mut end = count;
        while end > 0 {
            ranges.push((previous[end], end));
            end = previous[end];
        }
        let mut lines = Vec::with_capacity(ranges.len());
        for (index, (start, end)) in ranges.into_iter().rev().enumerate() {
            let mut line = self.line(index);
            for chunk in &chunks[start..end] {
                self.push(&mut line, chunk.piece, chunk.start, chunk.end)?;
            }
            let hyphen = hyphens[end - 1].take().filter(|_| end < count);
            self.close(&mut line, hyphen);
            lines.push(line);
        }
        Ok(Some(lines))
    }

    fn trim_end(&self, segments: &mut Vec<Segment>) {
        if self.options.rules.every_space {
            return;
        }
        while let Some(tail) = segments.last_mut() {
            let trimmed = tail.text.trim_end_matches(SPACES).len();
            if tail.tab || trimmed == 0 {
                segments.pop();
                continue;
            }
            if let (true, Some((piece, start, _))) = (trimmed < tail.text.len(), tail.source) {
                *tail = self.segment(piece, start, start + trimmed);
            }
            break;
        }
    }

    /// Find which way each part of the lines goes, and divide those that go both.
    fn direct(&self, lines: &mut [Line], rtl: bool) {
        let base = u8::from(rtl);
        let parts = self.pieces.iter().map(|p| (p.seen(), p.style.rtl));
        let (mut levels, whole) = bidi::levels(parts, rtl);
        let mut from = 0;
        let starts: Vec<_> = self
            .pieces
            .iter()
            .map(|piece| {
                from += piece.seen().len();
                from - piece.seen().len()
            })
            .collect();

        for line in lines {
            // Spaces that stay at the end of a line are at the end of it.
            for segment in line.segments.iter().rev() {
                let Some((piece, start, end)) = segment.source else {
                    break;
                };
                let text = &self.pieces[piece].text[start..end];
                let seen = start + text.trim_end_matches(SPACES).len();
                levels[starts[piece] + seen..starts[piece] + end].fill(base);
                if seen > start {
                    break;
                }
            }

            let mut out: Vec<Segment> = Vec::with_capacity(line.segments.len());
            for mut segment in std::mem::take(&mut line.segments) {
                let Some((piece, start, end)) = segment.source.filter(|s| s.1 < s.2) else {
                    segment.isolate = out
                        .last()
                        .filter(|_| segment.hyphen)
                        .and_then(|s| s.isolate);
                    segment.level = match (&segment.inline, out.last()) {
                        (Some(_), _) => segment.place.map_or(base, |piece| levels[starts[piece]]),
                        (_, Some(tail)) if segment.hyphen => tail.level,
                        _ => base,
                    };
                    out.push(segment);
                    continue;
                };
                let levels = &levels[starts[piece] + start..starts[piece] + end];
                let isolate = whole[piece].map(|level| (piece, level));
                let mut at = 0;
                for part in levels.chunk_by(|a, b| a == b) {
                    let part = (at, at + part.len(), part[0]);
                    let mut segment = self.segment(piece, start + part.0, start + part.1);
                    (segment.level, segment.isolate) = (part.2, isolate);
                    out.push(segment);
                    at = part.1;
                }
            }
            line.segments = out;
        }
    }

    /// Returns whether anything was left out.
    fn truncate(&mut self, lines: &mut Vec<Line>, max_width: f32) -> Result<bool> {
        if max_width == WORDS {
            return Ok(false);
        }
        let options = self.options;
        let hidden = options.max_lines.is_some_and(|max| lines.len() > max);
        if let Some(max) = options.max_lines {
            lines.truncate(max);
        }
        let index = lines.len().saturating_sub(1);
        let Some(line) = lines.last_mut() else {
            return Ok(hidden);
        };
        let taken = line.taken.0 + line.taken.1;
        let available = max_width - taken - options.line_indent(index);
        let width: f32 = line.segments.iter().map(|s| s.width).sum();
        let overflows = options.nowrap && width > available + EPSILON;
        if !options.ellipsis || !max_width.is_finite() || !(hidden || overflows) {
            return Ok(hidden);
        }

        const ELLIPSIS: &str = "…";
        let segments = &mut line.segments;
        segments.pop_if(|tail| tail.hyphen);
        let text = |s: &&Segment| !s.tab && s.inline.is_none();
        let Some(mut ellipsis) = segments.iter().rfind(text).cloned() else {
            return Ok(true);
        };
        let shape = self.fonts.shape(&ellipsis.style.font, ELLIPSIS)?;
        ellipsis.text = ELLIPSIS.into();
        ellipsis.width = shape.width(0, ELLIPSIS.len());
        ellipsis.shape = Some((shape, 0, ELLIPSIS.len()));
        ellipsis.source = None;

        loop {
            self.trim_end(segments);
            let width: f32 = segments.iter().map(|s| s.width).sum();
            let spare = available - ellipsis.width - width;
            if spare >= -EPSILON {
                segments.push(ellipsis);
                return Ok(true);
            }
            let Some(tail) = segments.pop() else {
                // Not even the ellipsis fits.
                return Ok(true);
            };
            let Some((piece, start, end)) = tail.source else {
                continue;
            };
            let cuts = breaks::graphemes(&self.pieces[piece].text[start..end]);
            let cut = cuts
                .into_iter()
                .rfind(|at| self.width(piece, start, start + at, 0.) <= tail.width + spare);
            if let Some(cut) = cut {
                segments.push(self.segment(piece, start, start + cut));
            }
        }
    }
}

impl Line {
    /// Its segments from left to right.
    fn order(&self) -> Vec<usize> {
        if self.segments.iter().all(|s| s.level == 0) {
            return (0..self.segments.len()).collect();
        }
        let (mut levels, mut which) = (Vec::new(), Vec::new());
        let mut before = None;
        for (index, segment) in self.segments.iter().enumerate() {
            if segment.isolate != before {
                // What has a direction of its own does not mix with what is next
                // to it, as if there were something in between.
                for (_, level) in before.iter().chain(&segment.isolate) {
                    levels.push(*level);
                    which.push(None);
                }
                before = segment.isolate;
            }
            levels.push(segment.level);
            which.push(Some(index));
        }
        let order = bidi::order(&levels).into_iter();
        order.filter_map(|at| which[at]).collect()
    }
}

/// Find how high a line is, and where its baseline is. Where the distance between
/// lines is given, letters of another size or font do not change it.
fn settle(line: &mut Line, options: &TextOptions) {
    let (mut above, mut below) = (0f32, 0f32);
    let (mut raised, mut lowered) = (f32::INFINITY, 0f32);
    for segment in &line.segments {
        let height = segment.height();
        let (over, under) = match (&segment.inline, options.line_height, line.fixed) {
            (Some(Inline { align, .. }), ..) if matches!(align, Align::Top | Align::Bottom) => {
                continue;
            }
            (None, _, Some(fixed)) => fixed,
            (inline, given, _) => {
                let leading = match (inline, given) {
                    (None, Some(LineHeight::Times(times))) => {
                        (segment.style.font.size * times - height) / 2.
                    }
                    _ => 0.,
                };
                let (ascent, descent) = (segment.ascent, segment.descent);
                (
                    leading + ascent - segment.shift,
                    leading + descent + segment.shift,
                )
            }
        };
        above = above.max(over);
        below = below.max(under);
        raised = raised.min(segment.style.offset_y);
        lowered = lowered.max(segment.style.offset_y);
    }
    let raised = if raised.is_finite() { raised } else { 0. };
    // Boxes at the top or the bottom of the line make it grow at the other end if
    // they are taller than the rest.
    let edges = |s: &&mut Segment| {
        let align = s.inline.as_ref().map(|inline| inline.align);
        matches!(align, Some(Align::Top | Align::Bottom))
    };
    for segment in line.segments.iter().filter(|s| s.inline.is_some()) {
        let more = segment.height() - (above + below - raised + lowered);
        match segment.inline.as_ref().map(|inline| inline.align) {
            Some(Align::Top) if more > 0. => below += more,
            Some(Align::Bottom) if more > 0. => above += more,
            _ => {}
        }
    }
    for segment in line.segments.iter_mut().filter(edges) {
        let height = segment.height();
        // The offset of the text does not apply to the edges of the line.
        let offset = segment.style.offset_y;
        segment.ascent = match segment.inline.as_ref().map(|inline| inline.align) {
            Some(Align::Top) => above - raised + offset,
            _ => height - (below + lowered) + offset,
        };
        segment.descent = height - segment.ascent;
    }
    line.baseline = line.skip + above - raised;
    line.height = line.skip + above + below - raised + lowered;
}

/// The gaps between the letters of a line, if those are to be widened.
fn gaps(line: &Line, spread: Spread) -> Option<usize> {
    if spread == Spread::Words {
        return None;
    }
    let letters: Option<usize> = line.segments.iter().map(Segment::letters).sum();
    letters?.checked_sub(1)
}

fn finish(mut lines: Vec<Line>, struts: &[Segment], options: &TextOptions, rtl: bool) -> Paragraph {
    let count = lines.len();
    let (mut width, mut height) = (0f32, 0f32);
    for (index, line) in lines.iter_mut().enumerate() {
        if line.segments.is_empty() {
            line.segments = struts.to_vec();
            settle(line, options);
            line.segments.clear();
        } else {
            settle(line, options);
        }
        line.width = options.line_indent(index);
        line.width += line.segments.iter().map(|s| s.width).sum::<f32>();
        line.align = options.align_of(index + 1 == count, rtl);
        let justify = line.align == TextAlign::Justify;
        line.spaces = match justify || index + 1 < count {
            true => line.segments.iter().map(Segment::spaces).sum(),
            false => 0,
        };
        if justify {
            line.gaps = gaps(line, options.spread).unwrap_or(0);
        }
        let keep = match line.gaps {
            0 if !justify => Keep::Nothing,
            0 => Keep::Spaces,
            _ => Keep::Letters,
        };
        line.segments = merge(std::mem::take(&mut line.segments), keep);
        width = width.max(line.taken.0 + line.width + line.taken.1);
        height += line.height;
    }
    Paragraph {
        width,
        height,
        lines,
        rtl,
        space_before: 0.,
        truncated: false,
        first: 0,
    }
}

/// What justification needs to find in a line again.
#[derive(Clone, Copy, PartialEq)]
enum Keep {
    Nothing,
    Spaces,
    /// Where each letter is, which is not known of text shaped in parts.
    Letters,
}

/// Join neighbours in the same style, so a line is drawn and reported in runs
/// rather than words.
fn merge(segments: Vec<Segment>, keep: Keep) -> Vec<Segment> {
    let goes_on = |a: &Segment, b: &Segment| match (&a.shape, &b.shape) {
        (Some((a, _, end)), Some((b, start, _))) => end == start && Rc::ptr_eq(a, b),
        _ => false,
    };
    let blank = |s: &Segment| !s.text.is_empty() && s.text.trim().is_empty();
    let mut out: Vec<Segment> = Vec::with_capacity(segments.len());
    for segment in segments {
        match out.last_mut() {
            Some(tail)
                if tail.style.id == segment.style.id
                    && (Rc::ptr_eq(&tail.style, &segment.style)
                        || tail.style.font.key == segment.style.font.key)
                    && tail.link == segment.link
                    && tail.level == segment.level
                    && tail.isolate == segment.isolate
                    && tail.inline.is_none()
                    && segment.inline.is_none()
                    && !tail.tab
                    && !segment.tab
                    && match keep {
                        Keep::Nothing => true,
                        Keep::Spaces => !blank(tail) && !blank(&segment),
                        Keep::Letters => goes_on(tail, &segment),
                    } =>
            {
                tail.shape = match (tail.shape.take(), segment.shape) {
                    (Some((a, start, middle)), Some((b, next, end)))
                        if middle == next && Rc::ptr_eq(&a, &b) =>
                    {
                        Some((a, start, end))
                    }
                    _ => None,
                };
                tail.text.push_str(&segment.text);
                tail.width += segment.width;
            }
            _ => out.push(segment),
        }
    }
    out
}

/// Where a segment ended up: its left edge, baseline and drawn width.
pub struct Placed<'a> {
    pub segment: &'a Segment,
    pub x: f32,
    pub baseline: f32,
    pub width: f32,
    /// Extra space justification adds to each space.
    pub stretch: f32,
    /// What it adds between letters instead.
    pub apart: f32,
    pub rtl: bool,
}

impl Placed<'_> {
    /// Whether its glyphs are where they are in the whole text, so that it need
    /// not be shaped again.
    pub fn is_level(&self) -> bool {
        self.segment.level == 0
    }

    /// Skia leaves out the spaces that text ends with, which are on the left
    /// when it is written from right to left.
    pub fn hanging(&self) -> f32 {
        let Segment { text, shape, .. } = self.segment;
        let (true, Some((shape, start, end))) = (self.rtl, shape) else {
            return 0.;
        };
        let spaces = text.len() - text.trim_end_matches(' ').len();
        if spaces == 0 || spaces == text.len() || end - start != text.len() {
            return 0.;
        }
        shape.width(end - spaces, *end) + self.stretch * spaces as f32
    }

    /// A box among the text, and the position of its corner.
    pub fn inline(&self, frame: &Frame) -> Option<(&Boxed, f32, f32)> {
        let boxed = &*self.segment.inline.as_ref()?.boxed;
        let (x, y, ..) = self.area(frame);
        Some((boxed, x + boxed.margin.left, y + boxed.margin.top))
    }

    /// Its corner and size on the page.
    pub fn area(&self, frame: &Frame) -> (f32, f32, f32, f32) {
        frame.area(self.x, self.top(), self.width, self.segment.height())
    }

    pub fn top(&self) -> f32 {
        self.baseline - self.segment.ascent
    }
}

/// The box text is placed in: where its content starts, the border box's extent
/// along the line, and how much of that is padding and border.
#[derive(Clone, Copy)]
pub struct Frame {
    pub x: f32,
    pub y: f32,
    pub extent: f32,
    pub inset: f32,
    pub vertical: Option<Upright>,
}

/// What is needed to go from vertical lines to the page.
#[derive(Clone, Copy)]
pub struct Upright {
    /// The top right corner of the box, around which the lines are turned.
    pub corner: (f32, f32),
    /// The room for all lines, from right to left.
    pub room: f32,
    pub first: Vertical,
}

impl Frame {
    /// The corner and size on the page of something along the lines.
    fn area(&self, x: f32, y: f32, width: f32, height: f32) -> (f32, f32, f32, f32) {
        match self.vertical {
            None => (x, y, width, height),
            Some(Upright { corner, .. }) => (corner.0 - y - height, corner.1 + x, height, width),
        }
    }

    /// Where something begins that lies below the lines before it. The first line
    /// can be on the left, but the top of each is always on the right.
    fn top(&self, top: f32, height: f32) -> f32 {
        match self.vertical {
            Some(Upright {
                first: Vertical::FromLeft,
                room,
                ..
            }) => 2. * self.y + room - top - height,
            _ => top,
        }
    }

    /// A box that text flows around, and the position of its corner.
    pub fn float<'a>(&self, float: &'a Float) -> (&'a Boxed, f32, f32) {
        let boxed = &*float.boxed;
        let left = match float.side {
            Side::Left => float.inset,
            Side::Right => self.extent - self.inset - float.inset - float.width,
        };
        let (width, height) = (float.width, float.height);
        let top = self.top(self.y + float.top, height);
        let (x, y, ..) = self.area(self.x + left, top, width, height);
        (boxed, x + boxed.margin.left, y + boxed.margin.top)
    }

    /// Unwrapped text can be wider than its box, and then overflows it. Next to
    /// floats the lines are as wide as the box, or they would end up on those.
    pub fn width(&self, flow: &Flow, paragraph: &Paragraph) -> f32 {
        match flow.floats.is_empty() {
            true => self.extent.max(paragraph.width) - self.inset,
            false => self.extent - self.inset,
        }
    }
}

/// Position every segment, one list per paragraph and line.
pub fn place<'a>(flow: &'a Flow, options: &TextOptions, frame: Frame) -> Vec<Vec<Vec<Placed<'a>>>> {
    let mut top = frame.y;
    let mut out = Vec::with_capacity(flow.paragraphs.len());
    for paragraph in &flow.paragraphs {
        top += paragraph.space_before;
        let width = frame.width(flow, paragraph);
        let mut lines = Vec::with_capacity(paragraph.lines.len());
        for (index, line) in paragraph.lines.iter().enumerate() {
            let (left, right) = line.taken;
            let mut spare = width - left - right - line.width;
            if !flow.floats.is_empty() {
                // Lines that are too long for the room run over its end.
                spare = spare.max(0.);
            }
            let justify = line.align == TextAlign::Justify && spare > 0.;
            let share = |count: usize| spare / count as f32;
            let (stretch, apart) = match (line.spaces, line.gaps) {
                _ if !justify => (0., 0.),
                (_, gaps @ 1..) => (0., share(gaps)),
                (spaces @ 1.., _) => (share(spaces), 0.),
                _ => (0., 0.),
            };
            let mut gaps = line.gaps;
            let ahead = match line.align {
                TextAlign::Center => spare / 2.,
                TextAlign::Right if !paragraph.rtl => spare,
                TextAlign::Left if paragraph.rtl => spare,
                _ => 0.,
            } + options.line_indent(paragraph.first + index);
            let start = frame.top(top + line.skip, line.height - line.skip);
            let baseline = start + line.baseline - line.skip;
            let mut placed: Vec<Placed> = Vec::with_capacity(line.segments.len());
            for segment in &line.segments {
                let mut drawn = segment.width + stretch * segment.spaces() as f32;
                if apart != 0. {
                    // There is no gap after the last letter of the line.
                    let own = segment.letters().unwrap_or(0).min(gaps);
                    gaps -= own;
                    drawn += apart * own as f32;
                }
                placed.push(Placed {
                    segment,
                    x: 0.,
                    baseline: baseline + segment.style.offset_y + segment.shift,
                    width: drawn,
                    stretch,
                    apart,
                    rtl: segment.level % 2 == 1,
                });
            }
            let mut cursor = match paragraph.rtl {
                false => left + ahead,
                true => width - right - ahead - placed.iter().map(|p| p.width).sum::<f32>(),
            };
            for index in line.order() {
                placed[index].x = frame.x + cursor;
                cursor += placed[index].width;
            }
            lines.push(placed);
            top += line.height;
        }
        out.push(lines);
    }
    out
}
