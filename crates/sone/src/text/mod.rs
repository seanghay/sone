//! Paragraph layout: line breaking, alignment, tabs and truncation.
pub mod breaks;
pub mod floats;
pub mod fonts;
pub mod look;
pub mod range;
mod vertical;

use std::rc::Rc;

use crate::{
    doc::{
        Direction, FontSpec, LineHeight, Script, Span, Spread, Style, Text, TextAlign, TextOptions,
        Vertical, OBJECT,
    },
    error::Result,
    layout::Boxed,
    text::{
        floats::{Float, Side},
        fonts::{Fonts, Shape},
    },
};

/// Slack when comparing widths, so text sized to its own width still fits after
/// a round trip through layout.
const EPSILON: f32 = 0.01;
const DEFAULT_TAB: f32 = 40.;
const MIN_TAB: f32 = 4.;
const SPACES: [char; 2] = [' ', '\t'];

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
            Some((shape, start, end)) if self.style.rtl != Some(true) => {
                shape.letters(*start, *end)
            }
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
    /// Spaces that justification may widen; none on the last line.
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
    words: Rc<Vec<usize>>,
    /// Where it can break if it is too long for a line otherwise.
    finer: Rc<Vec<usize>>,
    /// Whether it cannot begin a line. Only vertical text, and text that breaks
    /// at spaces, looks past the ends of spans for that.
    stays: bool,
}

/// Find where a paragraph can break, whatever spans it consists of.
fn break_across(fonts: &mut Fonts, pieces: &mut [Piece], options: &TextOptions) {
    let text: String = pieces.iter().map(|piece| piece.text).collect();
    let breaks = match options.keep_all {
        true => fonts.spaces(&text),
        false => fonts.letters(&text),
    };
    let mut start = 0;
    for piece in pieces {
        let end = start + piece.text.len();
        let first = breaks.partition_point(|at| *at <= start);
        let last = breaks.partition_point(|at| *at < end);
        let inside = breaks[first..last.max(first)].iter();
        piece.words = Rc::new(inside.map(|at| at - start).collect());
        piece.stays = start > 0 && breaks.binary_search(&start).is_err();
        start = end;
    }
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

fn is_rtl(c: char) -> bool {
    matches!(c,
        '\u{590}'..='\u{74f}' | '\u{750}'..='\u{77f}' | '\u{7c0}'..='\u{86f}'
        | '\u{8a0}'..='\u{8ff}' | '\u{fb1d}'..='\u{fdff}' | '\u{fe70}'..='\u{feff}')
}

/// First-strong direction (UBA rules P2 and P3).
fn starts_rtl<'a>(mut texts: impl Iterator<Item = &'a str>) -> bool {
    texts
        .find_map(|text| {
            text.chars()
                .find_map(|c| (is_rtl(c) || c.is_alphabetic()).then(|| is_rtl(c)))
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
    let mut paragraphs = blocks
        .into_iter()
        .map(|block| {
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
                        words: Rc::default(),
                        finer: Rc::default(),
                        stays: false,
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
                let words = match options.vertical {
                    _ if options.nowrap => Rc::default(),
                    None => fonts.words(text),
                    Some(_) if options.keep_all => fonts.letters(text),
                    Some(_) => Rc::default(),
                };
                pieces.push(Piece {
                    shape,
                    finer: match options.keep_all {
                        true => words.clone(),
                        false => Rc::default(),
                    },
                    words,
                    stays: false,
                    style,
                    text,
                    ascent,
                    descent,
                    shift,
                    inline: None,
                    link: span.link,
                });
            }
            if (options.vertical.is_some() || options.keep_all) && !options.nowrap {
                break_across(fonts, &mut pieces, options);
            }
            let blank = |piece: &Piece| match &piece.inline {
                Some(inline) => inline.float.is_some(),
                None => piece.text.trim_matches(SPACES).is_empty(),
            };
            let space = if pieces.iter().all(blank) {
                0.
            } else {
                spacing
            };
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
            floats = breaker.floats;
            let paragraph = Paragraph {
                truncated,
                ..finish(lines, options, rtl)
            };
            if paragraph.height > 0. {
                top += space + paragraph.height;
                spacing = options.paragraph_spacing;
            }
            Ok(paragraph)
        })
        .collect::<Result<Vec<_>>>()?;

    // Blank lines have no height, so they get no space either. That way one or
    // two newlines between paragraphs look the same.
    for paragraph in paragraphs.iter_mut().filter(|p| p.height > 0.).skip(1) {
        paragraph.space_before = options.paragraph_spacing;
    }
    Ok(Flow { paragraphs, floats })
}

impl Breaker<'_> {
    fn lines(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let wraps = !self.options.nowrap && max_width.is_finite();
        let floats = |p: &Piece| p.inline.as_ref().is_some_and(|i| i.float.is_some());
        let mut lines = if max_width == WORDS && !self.options.nowrap {
            self.words()?
        } else if self.pieces.iter().any(floats) || floats::clear(&self.floats, self.top).is_some()
        {
            // Only one line after the other shows how much room each has.
            return self.flowing(max_width);
        } else if wraps && self.options.balance {
            self.balanced(max_width)?
        } else if let Some(lines) = (wraps && self.options.knuth_plass)
            .then(|| self.knuth_plass(max_width))
            .transpose()?
            .flatten()
        {
            lines
        } else {
            self.greedy(max_width)?
        };
        for line in &mut lines {
            let length = |line: &Line| line.segments.iter().map(|s| s.text.len()).sum::<usize>();
            let before = length(line);
            self.trim_end(&mut line.segments);
            line.trimmed = length(line) < before;
        }
        Ok(lines)
    }

    /// Fill one line after the other, next to floats or below them.
    fn flowing(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let chunks = self.chunks();
        let (mut lines, mut top) = (Vec::new(), self.top);
        let mut at = (0, chunks.first().map_or(0, |chunk| chunk.1));
        let mut kept = None;
        loop {
            if self.options.max_lines == Some(lines.len()) {
                // The floats in lines that are left out go with them.
                kept = Some(self.floats.len());
            }
            let line = self.beside(&chunks, &mut at, lines.len(), top, max_width)?;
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

    /// Fill a line from `at` on, a chunk and a place in it. The higher the line,
    /// the more floats there can be next to it.
    fn beside(
        &mut self,
        chunks: &[(usize, usize, usize)],
        at: &mut (usize, usize),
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
            line.taken = floats::taken(&self.floats, top, top + height);
            while let Some(&(piece, begin, end)) = chunks.get(next.0) {
                let from = next.1.max(begin);
                let after = (next.0 + 1, 0);
                let room = max_width - line.taken.0 - line.taken.1;
                let inline = self.pieces[piece].inline.clone();
                if let Some((inline, side)) = inline.and_then(|i| i.float.map(|side| (i, side))) {
                    next = after;
                    let spaces = line.segments.last().map_or(0., |tail| {
                        let trimmed = tail.text.trim_end_matches(SPACES).len();
                        match (&tail.shape, tail.tab) {
                            (Some((shape, from, to)), false) => shape.width(from + trimmed, *to),
                            _ => 0.,
                        }
                    });
                    let used = line.width - spaces + inline.size().0;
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
                let width = self.width(piece, from, end, line.width);
                let tail = match line.segments.is_empty() {
                    true => 0.,
                    false => self.tail(piece, end),
                };
                if !wraps || line.width + width + tail <= room + EPSILON {
                    self.push(&mut line, piece, from, end)?;
                    next = after;
                    continue;
                }
                let mut from = from;
                if line.segments.is_empty() {
                    // Rather go below a float than cut a word.
                    let below = floats::clear(&self.floats, top);
                    if let (Some(below), true) = (below, line.taken != (0., 0.)) {
                        (*at, count) = (next, self.floats.len());
                        (top, height) = (below, 0.);
                        continue 'line;
                    }
                    let cut = self.fit(piece, from, end, room - line.width, line.width);
                    self.push(&mut line, piece, from, cut)?;
                    from = cut;
                }
                // Spaces at a wrap vanish.
                from = self.skip_spaces(piece, from, end);
                next = if from < end { (next.0, from) } else { after };
                break;
            }

            let length = |line: &Line| line.segments.iter().map(|s| s.text.len()).sum::<usize>();
            let before = length(&line);
            self.trim_end(&mut line.segments);
            line.trimmed = length(&line) < before;
            settle(&mut line, self.options);
            let taken = floats::taken(&self.floats, top, top + line.height);
            if line.height > height + EPSILON && taken != line.taken {
                height = line.height;
                continue;
            }
            for (inline, side) in waiting {
                floats::add(
                    &mut self.floats,
                    &inline,
                    side,
                    top + line.height,
                    max_width,
                );
            }
            line.skip = top - start;
            line.height += line.skip;
            *at = next;
            return Ok(line);
        }
    }

    /// Unbreakable stretches of text: piece, start and end.
    fn chunks(&self) -> Vec<(usize, usize, usize)> {
        let mut out = Vec::new();
        for (index, piece) in self.pieces.iter().enumerate() {
            let mut start = 0;
            for end in piece.words.iter().copied().chain([piece.text.len()]) {
                if end > start {
                    out.push((index, start, end));
                    start = end;
                }
            }
        }
        out
    }

    /// The width of the pieces after a chunk that have to be on the same line.
    fn tail(&self, piece: usize, end: usize) -> f32 {
        if end < self.pieces[piece].text.len() {
            return 0.;
        }
        let mut width = 0.;
        for next in self.pieces[piece + 1..].iter().take_while(|p| p.stays) {
            let end = next.words.first().copied().unwrap_or(next.text.len());
            let shown = next.text[..end].trim_end_matches(SPACES).len();
            width += next.shape.width(0, shown);
            if end < next.text.len() {
                break;
            }
        }
        width
    }

    fn next_tab(&self, x: f32) -> f32 {
        let stops = self.options.tab_stops.iter();
        stops.copied().find(|s| *s > x).unwrap_or(x + DEFAULT_TAB)
    }

    fn has_tabs(&self, text: &str) -> bool {
        !self.options.tab_stops.is_empty() && text.contains('\t')
    }

    /// Width of part of a piece that starts `x` into its line.
    fn width(&self, piece: usize, start: usize, end: usize, x: f32) -> f32 {
        let Piece { text, shape, .. } = &self.pieces[piece];
        if !self.has_tabs(&text[start..end]) {
            return shape.width(start, end);
        }
        let (mut at, mut cursor) = (start, x);
        for part in text[start..end].split('\t') {
            if at > start {
                cursor = self.next_tab(cursor);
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
        }
    }

    fn push(&mut self, line: &mut Line, piece: usize, start: usize, end: usize) -> Result<()> {
        let text = self.pieces[piece].text;
        if !self.has_tabs(&text[start..end]) {
            let segment = self.segment(piece, start, end);
            line.width += segment.width;
            line.segments.push(segment);
            return Ok(());
        }
        let mut at = start;
        for part in text[start..end].split('\t') {
            if at > start {
                let gap = (self.next_tab(line.width) - line.width).max(MIN_TAB);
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

    fn words(&mut self) -> Result<Vec<Line>> {
        let mut lines = Vec::new();
        for (piece, start, end) in self.chunks() {
            let mut line = self.line(lines.len());
            match &self.pieces[piece].inline {
                Some(inline) if inline.float.is_some() => line.taken.0 = inline.size().0,
                _ => self.push(&mut line, piece, start, end)?,
            }
            lines.push(line);
        }
        if lines.is_empty() {
            lines.push(self.line(0));
        }
        Ok(lines)
    }

    fn greedy(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let wraps = !self.options.nowrap && max_width.is_finite();
        let mut lines = Vec::new();
        let mut line = self.line(0);
        for (piece, mut start, end) in self.chunks() {
            while start < end {
                let width = self.width(piece, start, end, line.width);
                let tail = match line.segments.is_empty() {
                    true => 0.,
                    false => self.tail(piece, end),
                };
                if !wraps || line.width + width + tail <= max_width + EPSILON {
                    self.push(&mut line, piece, start, end)?;
                    break;
                }
                if line.segments.is_empty() {
                    // A single chunk wider than the line: split between
                    // characters, always taking at least one.
                    let cut = self.fit(piece, start, end, max_width - line.width, line.width);
                    self.push(&mut line, piece, start, cut)?;
                    start = cut;
                }
                start = self.skip_spaces(piece, start, end);
                if start >= end && !line.segments.is_empty() && end > 0 {
                    // Spaces at a wrap vanish, but they do end the line.
                    if self.width(piece, start, end, 0.) == 0. && line.width <= max_width {
                        let next = self.line(lines.len() + 1);
                        lines.push(std::mem::replace(&mut line, next));
                    }
                    break;
                }
                let next = self.line(lines.len() + 1);
                lines.push(std::mem::replace(&mut line, next));
            }
        }
        // Trailing spaces that wrapped leave nothing on the line they began.
        if lines.is_empty() || !line.segments.is_empty() {
            lines.push(line);
        }
        Ok(lines)
    }

    fn skip_spaces(&self, piece: usize, start: usize, end: usize) -> usize {
        let rest = &self.pieces[piece].text[start..end];
        end - rest.trim_start_matches(SPACES).len()
    }

    /// The furthest character boundary that fits in `available`, or rather the
    /// end of a word if there is one.
    fn fit(&self, piece: usize, start: usize, end: usize, available: f32, x: f32) -> usize {
        let finer = self.pieces[piece].finer.iter().copied();
        let inside = finer.filter(|at| (start + 1..end).contains(at));
        let fits = |at: &usize| self.width(piece, start, *at, x) <= available + EPSILON;
        if let Some(word) = inside.take_while(fits).last() {
            return word;
        }
        let mut best = None;
        for at in breaks::graphemes(&self.pieces[piece].text[start..end]) {
            let fits = self.width(piece, start, start + at, x) <= available + EPSILON;
            if best.is_some() && !fits {
                break;
            }
            best = Some(start + at);
            if !fits {
                break;
            }
        }
        best.unwrap_or(end)
    }

    /// The narrowest width that needs no more lines than `max_width` does.
    fn balanced(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let reference = self.greedy(max_width)?;
        let target = reference.len();
        if target <= 1 {
            return Ok(reference);
        }
        let widest = reference.iter().fold(0f32, |w, line| w.max(line.width));
        let (mut low, mut high) = (widest / target as f32, max_width);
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
        if self.pieces.iter().any(|p| p.text.contains('\t')) {
            return Ok(None);
        }
        let chunks = self.chunks();
        let count = chunks.len();
        if count == 0 {
            return Ok(None);
        }
        let blank: Vec<bool> = chunks
            .iter()
            .map(|&(p, a, b)| self.pieces[p].text[a..b].trim().is_empty())
            .collect();
        // Offsets along the unwrapped text of each chunk's start, and of its
        // last visible character.
        let mut starts = Vec::with_capacity(count + 1);
        let mut visible = Vec::with_capacity(count);
        let mut x = 0f32;
        for &(p, a, b) in &chunks {
            let piece = &self.pieces[p];
            let trimmed = a + piece.text[a..b].trim_end_matches(SPACES).len();
            starts.push(x);
            visible.push(x + piece.shape.width(a, trimmed));
            x += piece.shape.width(a, b);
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
                if !blank[end - 1] {
                    last = Some(end - 1);
                }
                if end < count && blank[end] {
                    continue;
                }
                if end < count && chunks[end].1 == 0 && self.pieces[chunks[end].0].stays {
                    continue;
                }
                let width = indent + last.map_or(0., |i| visible[i] - starts[start]);
                if width > max_width + EPSILON {
                    break;
                }
                let ratio = (max_width - width).max(0.) / max_width.max(1.);
                let badness = if end == count {
                    0.
                } else {
                    (ratio * 100.).powi(3) + 1.
                };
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
            for &(piece, a, b) in &chunks[start..end] {
                self.push(&mut line, piece, a, b)?;
            }
            lines.push(line);
        }
        Ok(Some(lines))
    }

    fn trim_end(&self, segments: &mut Vec<Segment>) {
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
    let letter = |c: char| breaks::is_unspaced(c) || breaks::is_upright(c);
    let mut segments = line.segments.iter();
    let wanted = match spread {
        Spread::Words => false,
        Spread::Letters => true,
        Spread::Auto => line.spaces == 0 && segments.any(|s| s.text.contains(letter)),
    };
    if !wanted {
        return None;
    }
    let letters: Option<usize> = line.segments.iter().map(Segment::letters).sum();
    letters?.checked_sub(1)
}

fn finish(mut lines: Vec<Line>, options: &TextOptions, rtl: bool) -> Paragraph {
    let count = lines.len();
    let justify = options.align == TextAlign::Justify;
    let (mut width, mut height) = (0f32, 0f32);
    for (index, line) in lines.iter_mut().enumerate() {
        settle(line, options);
        line.width = options.line_indent(index);
        line.width += line.segments.iter().map(|s| s.width).sum::<f32>();
        line.spaces = match index + 1 < count {
            true => line.segments.iter().map(Segment::spaces).sum(),
            false => 0,
        };
        if justify && !rtl && index + 1 < count {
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
            let justify = options.align == TextAlign::Justify && spare > 0.;
            let share = |count: usize| spare / count as f32;
            let (stretch, apart) = match (line.spaces, line.gaps) {
                _ if !justify => (0., 0.),
                (_, gaps @ 1..) => (0., share(gaps)),
                (spaces @ 1.., _) => (share(spaces), 0.),
                _ => (0., 0.),
            };
            let mut gaps = line.gaps;
            // LTR advances from the left edge, RTL back from the right one.
            let mut cursor = match (paragraph.rtl, options.align) {
                (false, TextAlign::Center) => left + spare / 2.,
                (false, TextAlign::Right) => left + spare,
                (false, TextAlign::Left | TextAlign::Justify) => {
                    left + options.line_indent(paragraph.first + index)
                }
                (false, TextAlign::Unset) => left,
                (true, TextAlign::Center) => width - right - spare / 2.,
                (true, TextAlign::Left) => width - right - spare,
                (true, _) => width - right,
            };
            let start = frame.top(top + line.skip, line.height - line.skip);
            let baseline = start + line.baseline - line.skip;
            let mut placed = Vec::with_capacity(line.segments.len());
            for segment in &line.segments {
                let mut drawn = segment.width + stretch * segment.spaces() as f32;
                if apart != 0. {
                    // There is no gap after the last letter of the line.
                    let own = segment.letters().unwrap_or(0).min(gaps);
                    gaps -= own;
                    drawn += apart * own as f32;
                }
                if paragraph.rtl {
                    cursor -= drawn;
                }
                placed.push(Placed {
                    segment,
                    x: frame.x + cursor,
                    baseline: baseline + segment.style.offset_y + segment.shift,
                    width: drawn,
                    stretch,
                    apart,
                    rtl: segment.style.rtl.unwrap_or(paragraph.rtl),
                });
                if !paragraph.rtl {
                    cursor += drawn;
                }
            }
            lines.push(placed);
            top += line.height;
        }
        out.push(lines);
    }
    out
}
