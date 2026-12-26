//! Paragraph layout: line breaking, alignment, tabs and truncation.
pub mod breaks;
pub mod fonts;

use std::rc::Rc;

use serde_json::{json, Value};

use crate::engine::{
    doc::{Direction, Style, Text, TextAlign, TextOptions},
    text::fonts::{Fonts, Shape},
    Result,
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
    /// Width before merging with its neighbours, reported in metadata.
    measured: f32,
    /// The glyphs of the text, as a range of a shaped run.
    pub shape: Option<(Rc<Shape>, usize, usize)>,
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
}

#[derive(Default)]
pub struct Line {
    pub baseline: f32,
    pub width: f32,
    pub height: f32,
    /// Spaces that justification may widen; none on the last line.
    pub spaces: usize,
    pub segments: Vec<Segment>,
}

pub struct Paragraph {
    pub width: f32,
    pub height: f32,
    pub lines: Vec<Line>,
    pub rtl: bool,
    pub space_before: f32,
    /// Whether text was left out to stay within a line limit or width.
    pub truncated: bool,
}

/// Width and height of paragraphs with the space between them.
pub fn measure(paragraphs: &[Paragraph]) -> (f32, f32) {
    let width = paragraphs.iter().fold(0f32, |w, p| w.max(p.width));
    let height: f32 = paragraphs.iter().map(|p| p.space_before + p.height).sum();
    (width, height.max(0.))
}

/// A span's text within one paragraph, shaped as a whole.
struct Piece<'a> {
    style: Rc<Style>,
    text: &'a str,
    shape: Rc<Shape>,
    ascent: f32,
    descent: f32,
    words: Rc<Vec<usize>>,
}

struct Breaker<'a> {
    fonts: &'a mut Fonts,
    options: &'a TextOptions,
    pieces: Vec<Piece<'a>>,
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

/// Lay out a text node at `max_width`; NaN or infinity never wraps. `base`
/// styles bare strings, separately from the node so autofit can resize it, and
/// `condense` scales the width of the spans to match.
pub fn layout(
    fonts: &mut Fonts,
    text: &Text,
    base: &Rc<Style>,
    condense: f32,
    max_width: f32,
) -> Result<Vec<Paragraph>> {
    let options = &text.options;
    let mut blocks: Vec<Vec<(Rc<Style>, &str)>> = vec![Vec::new()];
    for span in &text.spans {
        let style = match &span.style {
            Some(style) if condense != 1. => {
                let font = &style.font;
                &Rc::new(style.resized(font.size, font.scale * condense))
            }
            Some(style) => style,
            None => base,
        };
        for (index, part) in span.text.split('\n').enumerate() {
            if index > 0 {
                blocks.push(Vec::new());
            }
            blocks.last_mut().unwrap().push((style.clone(), part));
        }
    }

    let rtl = match options.direction {
        Direction::Ltr => false,
        Direction::Rtl => true,
        Direction::Auto => starts_rtl(text.spans.iter().map(|s| s.text.as_str())),
    };

    let mut paragraphs = blocks
        .into_iter()
        .map(|block| {
            let mut pieces = Vec::with_capacity(block.len());
            for (style, text) in block {
                let (ascent, descent) = fonts.metrics(&style.font)?;
                pieces.push(Piece {
                    shape: fonts.shape(&style.font, text)?,
                    words: if options.nowrap {
                        Rc::default()
                    } else {
                        fonts.words(text)
                    },
                    style,
                    text,
                    ascent,
                    descent,
                });
            }
            let mut breaker = Breaker {
                fonts: &mut *fonts,
                options,
                pieces,
            };
            let mut lines = breaker.lines(max_width)?;
            let truncated = breaker.truncate(&mut lines, max_width)?;
            Ok(Paragraph {
                truncated,
                ..finish(lines, options, rtl)
            })
        })
        .collect::<Result<Vec<_>>>()?;

    // Blank lines have no height, so they get no space either. That way one or
    // two newlines between paragraphs look the same.
    for paragraph in paragraphs.iter_mut().filter(|p| p.height > 0.).skip(1) {
        paragraph.space_before = options.paragraph_spacing;
    }
    Ok(paragraphs)
}

impl Breaker<'_> {
    fn lines(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let wraps = !self.options.nowrap && max_width.is_finite();
        let mut lines = if wraps && self.options.balance {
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
            self.trim_end(&mut line.segments);
        }
        Ok(lines)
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
            measured: width,
            shape: Some((source.shape.clone(), start, end)),
            source: Some((piece, start, end)),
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
            ..Line::default()
        }
    }

    fn greedy(&mut self, max_width: f32) -> Result<Vec<Line>> {
        let wraps = !self.options.nowrap && max_width.is_finite();
        let mut lines = Vec::new();
        let mut line = self.line(0);
        for (piece, mut start, end) in self.chunks() {
            while start < end {
                let width = self.width(piece, start, end, line.width);
                if !wraps || line.width + width <= max_width + EPSILON {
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

    /// The furthest character boundary that fits in `available`.
    fn fit(&self, piece: usize, start: usize, end: usize, available: f32, x: f32) -> usize {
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
        let options = self.options;
        let hidden = options.max_lines.is_some_and(|max| lines.len() > max);
        if let Some(max) = options.max_lines {
            lines.truncate(max);
        }
        let index = lines.len().saturating_sub(1);
        let Some(line) = lines.last_mut() else {
            return Ok(hidden);
        };
        let available = max_width - options.line_indent(index);
        let width: f32 = line.segments.iter().map(|s| s.width).sum();
        let overflows = options.nowrap && width > available + EPSILON;
        if !options.ellipsis || !max_width.is_finite() || !(hidden || overflows) {
            return Ok(hidden);
        }

        const ELLIPSIS: &str = "…";
        let segments = &mut line.segments;
        let Some(mut ellipsis) = segments.iter().rfind(|s| !s.tab).cloned() else {
            return Ok(true);
        };
        let shape = self.fonts.shape(&ellipsis.style.font, ELLIPSIS)?;
        ellipsis.text = ELLIPSIS.into();
        ellipsis.width = shape.width(0, ELLIPSIS.len());
        ellipsis.measured = ellipsis.width;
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

fn finish(mut lines: Vec<Line>, options: &TextOptions, rtl: bool) -> Paragraph {
    let count = lines.len();
    let (mut width, mut height) = (0f32, 0f32);
    for (index, line) in lines.iter_mut().enumerate() {
        let (mut above, mut below) = (0f32, 0f32);
        let (mut raised, mut lowered) = (f32::INFINITY, 0f32);
        line.width = options.line_indent(index);
        line.spaces = 0;
        for segment in &line.segments {
            line.width += segment.width;
            let height = segment.height();
            let leading = match options.line_height {
                Some(multiple) => (segment.style.font.size * multiple - height) / 2.,
                None => 0.,
            };
            above = above.max(leading + segment.ascent);
            below = below.max(leading + segment.descent);
            raised = raised.min(segment.style.offset_y);
            lowered = lowered.max(segment.style.offset_y);
            if index + 1 < count {
                line.spaces += segment.spaces();
            }
        }
        let raised = if raised.is_finite() { raised } else { 0. };
        line.baseline = above - raised;
        line.height = above + below - raised + lowered;
        line.segments = merge(
            std::mem::take(&mut line.segments),
            options.align == TextAlign::Justify,
        );
        width = width.max(line.width);
        height += line.height;
    }
    Paragraph {
        width,
        height,
        lines,
        rtl,
        space_before: 0.,
        truncated: false,
    }
}

/// Join neighbours in the same style, so a line is drawn and reported in runs
/// rather than words. Justified text keeps its spaces apart.
fn merge(segments: Vec<Segment>, justify: bool) -> Vec<Segment> {
    let blank = |s: &Segment| !s.text.is_empty() && s.text.trim().is_empty();
    let mut out: Vec<Segment> = Vec::with_capacity(segments.len());
    for segment in segments {
        match out.last_mut() {
            Some(tail)
                if tail.style.id == segment.style.id
                    && !tail.tab
                    && !segment.tab
                    && !(justify && (blank(tail) || blank(&segment))) =>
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
    pub rtl: bool,
}

impl Placed<'_> {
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
}

impl Frame {
    /// Unwrapped text can be wider than its box, and then overflows it.
    fn width(&self, paragraph: &Paragraph) -> f32 {
        self.extent.max(paragraph.width) - self.inset
    }
}

/// Position every segment, one list per paragraph and line.
pub fn place<'a>(
    paragraphs: &'a [Paragraph],
    options: &TextOptions,
    frame: Frame,
) -> Vec<Vec<Vec<Placed<'a>>>> {
    let mut top = frame.y;
    let mut out = Vec::with_capacity(paragraphs.len());
    for paragraph in paragraphs {
        top += paragraph.space_before;
        let width = frame.width(paragraph);
        let mut lines = Vec::with_capacity(paragraph.lines.len());
        for (index, line) in paragraph.lines.iter().enumerate() {
            let spare = width - line.width;
            let stretch = if options.align == TextAlign::Justify && spare > 0. && line.spaces > 0 {
                spare / line.spaces as f32
            } else {
                0.
            };
            // LTR advances from the left edge, RTL back from the right one.
            let mut cursor = match (paragraph.rtl, options.align) {
                (false, TextAlign::Center) => spare / 2.,
                (false, TextAlign::Right) => spare,
                (false, TextAlign::Left | TextAlign::Justify) => options.line_indent(index),
                (false, TextAlign::Unset) => 0.,
                (true, TextAlign::Center) => (width + line.width) / 2.,
                (true, TextAlign::Left) => line.width,
                (true, _) => width,
            };
            let mut placed = Vec::with_capacity(line.segments.len());
            for segment in &line.segments {
                let drawn = segment.width + stretch * segment.spaces() as f32;
                if paragraph.rtl {
                    cursor -= drawn;
                }
                placed.push(Placed {
                    segment,
                    x: frame.x + cursor,
                    baseline: top + line.baseline + segment.style.offset_y,
                    width: drawn,
                    stretch,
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

/// The `blocks` prop reported in metadata. `s` is the style's index, or -1 for
/// the text node's own; `src/render.ts` swaps it for the props.
pub fn describe(paragraphs: &[Paragraph], placed: &[Vec<Vec<Placed>>], frame: Frame) -> Value {
    let paragraphs = paragraphs.iter().zip(placed).map(|(paragraph, lines)| {
        let lines = paragraph.lines.iter().zip(lines).map(|(line, segments)| {
            let segments = segments.iter().map(|placed| {
                let s = placed.segment;
                let mut out = json!({
                    "s": s.style.id,
                    "text": s.text,
                    "width": s.width,
                    "height": s.height(),
                    "metrics": {
                        "width": s.measured,
                        "fontBoundingBoxAscent": s.ascent,
                        "fontBoundingBoxDescent": s.descent,
                    },
                    "run": {
                        "x": placed.x,
                        "y": placed.top(),
                        "width": placed.width,
                        "height": s.height(),
                    },
                });
                if s.tab {
                    out["isTab"] = true.into();
                }
                if let Some(leader) = &s.leader {
                    out["tabLeader"] = leader.as_str().into();
                }
                out
            });
            json!({
                "baseline": line.baseline,
                "width": line.width,
                "height": line.height,
                "spacesCount": line.spaces,
                "segments": segments.collect::<Vec<_>>(),
            })
        });
        json!({ "paragraph": {
            "width": frame.width(paragraph),
            "height": paragraph.height,
            "offsetY": 0,
            "baseDir": if paragraph.rtl { "rtl" } else { "ltr" },
            "lines": lines.collect::<Vec<_>>(),
        }})
    });
    paragraphs.collect::<Vec<_>>().into()
}
