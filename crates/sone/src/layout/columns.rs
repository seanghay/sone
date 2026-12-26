//! Columns side by side: their content is laid out as one long strip, which is
//! then cut where a page would be, and the pieces are put next to each other.
use std::{collections::HashMap, rc::Rc};

use super::{
    pages::{Pages, Step, TOUCH},
    Boxed, Slice, TextLayout,
};
use crate::{
    doc::Node,
    text::{floats::Float, Flow, Paragraph},
};

/// How high the columns may be.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Room {
    /// As high as they need to be.
    Free,
    Fixed(f32),
    /// What is left of a page, and the height of those after it.
    Pages(f32, f32),
}

/// Columns next to each other. There are more below them if not everything fits.
#[derive(Debug)]
pub struct Set {
    pub y: f32,
    pub height: f32,
    /// The part of the strip in each column.
    pub columns: Vec<(f32, f32)>,
}

/// Fill columns with a strip. `gap` is between sets of them.
pub fn arrange(strip: &Boxed, count: usize, balanced: bool, room: Room, gap: f32) -> Vec<Set> {
    let most = match room {
        Room::Free => f32::INFINITY,
        Room::Fixed(height) => height.max(1.),
        Room::Pages(_, rest) => rest.max(1.),
    };
    let pages = Pages::of(strip, most, true);
    let end = pages.end().max(strip.height);
    let whole = |height: f32| (height - TOUCH).ceil().max(0.);
    let highest = |columns: &[(f32, f32)]| {
        let heights = columns.iter().map(|(top, bottom)| bottom - top);
        whole(heights.fold(0f32, f32::max))
    };
    // Heights are rounded on the way here, and content that is as high as the box
    // around it still has to fit.
    if let Room::Fixed(height) = room {
        let free = arrange(strip, count, balanced, Room::Free, gap);
        if self::height(&free) <= height + 1. {
            return free;
        }
    }

    let mut sets = Vec::new();
    let (mut start, mut y) = (0f32, 0f32);
    loop {
        let height = match (room, sets.len()) {
            (Room::Pages(first, _), 0) => first.min(most),
            _ => most,
        };
        let last = if balanced {
            balance(&pages, start, height, end, count)
        } else {
            let (columns, next) = fill(&pages, start, height, end, count, false);
            next.is_none().then_some(columns)
        };
        if let Some(columns) = last {
            let height = highest(&columns);
            sets.push(Set { y, height, columns });
            return sets;
        }
        let (columns, next) = fill(&pages, start, height, end, count, false);
        let height = match height.is_finite() {
            true => height,
            false => highest(&columns),
        };
        sets.push(Set { y, height, columns });
        y += height;
        if !matches!(room, Room::Pages(..)) {
            y += gap;
        }
        start = next.unwrap_or(end);
    }
}

pub fn height(sets: &[Set]) -> f32 {
    sets.last().map_or(0., |set| set.y + set.height)
}

/// Fill columns one after the other, and say where to go on if they are full.
/// A `strict` attempt ends at the first column that cuts what should stay whole.
fn fill(
    pages: &Pages,
    mut start: f32,
    room: f32,
    end: f32,
    count: usize,
    strict: bool,
) -> (Vec<(f32, f32)>, Option<f32>) {
    let mut columns = Vec::with_capacity(count);
    // Where there is more room further down, that is better than cutting.
    let strict_here = strict || room < pages.height;
    while columns.len() < count {
        match pages.step(start, room, end) {
            Step::Last => {
                columns.push((start, end));
                return (columns, None);
            }
            Step::Cut { whole: false, .. } if strict_here => break,
            Step::Cut { at, next, .. } => {
                columns.push((start, at));
                if next <= start {
                    break;
                }
                start = next;
            }
        }
    }
    (columns, Some(start))
}

/// The lowest columns that hold everything, at most `most` high.
fn balance(
    pages: &Pages,
    start: f32,
    most: f32,
    end: f32,
    count: usize,
) -> Option<Vec<(f32, f32)>> {
    let attempt = |height, strict| match fill(pages, start, height, end, count, strict) {
        (columns, None) => Some(columns),
        _ => None,
    };
    // Whole pixels are close enough.
    let mut high = most.min((end - start).ceil());
    let mut best = attempt(high, true).or_else(|| attempt(high, false))?;
    let mut low = 0f32;
    while high - low > 1. {
        let middle = ((low + high) / 2.).ceil().min(high - 0.5);
        match attempt(middle, true) {
            Some(columns) => (high, best) = (middle, columns),
            None => low = middle,
        }
    }
    Some(best)
}

/// Cut a strip into columns and put them below each other as `sets` says. Every
/// piece comes with the index of its column.
pub fn place(strip: Boxed, sets: &[Set]) -> Vec<(usize, Boxed)> {
    let columns = sets.iter().flat_map(|set| {
        let columns = set.columns.iter().enumerate();
        columns.map(move |(index, column)| (index, set, column.0))
    });
    let mut columns = columns.peekable();
    let (mut out, mut rest) = (Vec::new(), Some(strip));
    let mut scissors = Scissors::default();
    while let Some(((index, set, top), mut column)) = columns.next().zip(rest.take()) {
        if let Some((_, _, next)) = columns.peek() {
            let at = next - top;
            scissors.spare = (set.height - at).max(0.);
            let (above, below) = scissors.cut(column, at);
            (column, rest) = (above, Some(below));
        }
        out.extend(column.children.into_iter().map(|mut child| {
            child.y += set.y;
            (index, child)
        }));
    }
    let mut grown = HashMap::new();
    for (_, child) in &mut out {
        scissors.grow(child, &mut grown);
    }
    out
}

/// A box without what is in it.
fn shell(of: &Boxed) -> Boxed {
    Boxed {
        node: of.node.clone(),
        children: Vec::new(),
        text: None,
        table: None,
        rows: Vec::new(),
        slice: None,
        ..*of
    }
}

/// The bottom of a box and everything in it, relative to its parent.
fn lowest(boxed: &Boxed) -> f32 {
    let children = boxed.children.iter().map(lowest);
    let inside = children.fold(boxed.height, f32::max);
    let text = boxed.text.as_ref().filter(|_| !in_one_piece(boxed));
    let text = text.map_or(0., |text| text.start(boxed) + text.height());
    boxed.y + inside.max(text)
}

/// Whether it can only be cut like a picture.
fn in_one_piece(boxed: &Boxed) -> bool {
    match (&boxed.text, &boxed.node.text) {
        (Some(layout), Some(text)) => layout.is_turned(&boxed.node) || text.clip_image.is_some(),
        _ => boxed.node.kind.is_leaf(),
    }
}

/// Cuts boxes in two.
#[derive(Default)]
struct Scissors {
    /// How much further the column goes. Boxes that are cut reach its end.
    spare: f32,
    /// How much higher that makes the whole boxes.
    grown: HashMap<*const Boxed, f32>,
}

impl Scissors {
    /// Which part of a child is above a line and which is below it.
    fn divide(&mut self, mut child: Boxed, at: f32) -> (Option<Boxed>, Option<Boxed>) {
        if child.y >= at - TOUCH {
            child.y = (child.y - at).max(0.);
            return (None, Some(child));
        }
        if lowest(&child) <= at + TOUCH {
            return (Some(child), None);
        }
        let from_top = at - child.y;
        let (above, below) = self.cut(child, from_top);
        (Some(above), Some(below))
    }

    /// Cut a box in two at a line, measured from its top.
    fn cut(&mut self, mut boxed: Boxed, at: f32) -> (Boxed, Boxed) {
        let solid = in_one_piece(&boxed);
        let (before, whole, goes_on) = match boxed.slice.take() {
            Some(slice) => (slice.before, slice.whole, slice.goes_on),
            None if solid => {
                let empty = shell(&boxed);
                let whole = std::mem::replace(&mut boxed, empty);
                (0., Rc::new(whole), false)
            }
            None => {
                let mut whole = shell(&boxed);
                whole.table = boxed.table.take();
                (0., Rc::new(whole), false)
            }
        };
        let mut below = shell(&boxed);
        if let Some(text) = &mut boxed.text {
            let start = text.start(&below);
            below.text = Some(text.cut(at - start, self));
        }
        for child in std::mem::take(&mut boxed.children) {
            let (first, second) = self.divide(child, at);
            boxed.children.extend(first);
            below.children.extend(second);
        }
        for (start, end) in std::mem::take(&mut boxed.rows) {
            if start < at - TOUCH {
                boxed.rows.push((start, end.min(at)));
            }
            if end > at + TOUCH {
                below.rows.push(((start - at).max(0.), end - at));
            }
        }

        // What sticks out of a box can go on after its end.
        let height = at.clamp(0., boxed.height);
        let mut spare = 0.;
        if height < boxed.height && !solid {
            spare = self.spare;
            *self.grown.entry(Rc::as_ptr(&whole)).or_default() += spare;
        }
        // As with CSS `box-decoration-break: slice`, there is no edge at a cut.
        below.y = 0.;
        below.height = boxed.height - height;
        (below.border.top, below.padding.top, below.margin.top) = (0., 0., 0.);
        boxed.height = height + spare;
        (
            boxed.border.bottom,
            boxed.padding.bottom,
            boxed.margin.bottom,
        ) = (0., 0., 0.);
        below.slice = Some(Slice {
            before: before + height + spare,
            whole: whole.clone(),
            goes_on,
        });
        boxed.slice = Some(Slice {
            before,
            whole,
            goes_on: true,
        });
        (boxed, below)
    }

    /// Give the parts of boxes the final height of the whole.
    fn grow(&self, boxed: &mut Boxed, done: &mut HashMap<*const Boxed, Rc<Boxed>>) {
        if let Some(slice) = &mut boxed.slice {
            let key = Rc::as_ptr(&slice.whole);
            if let Some(by) = self.grown.get(&key).filter(|by| **by > 0.) {
                let whole = done.entry(key).or_insert_with(|| {
                    let mut whole = (*slice.whole).clone();
                    whole.height += by;
                    Rc::new(whole)
                });
                slice.whole = whole.clone();
            }
        }
        for child in &mut boxed.children {
            self.grow(child, done);
        }
    }
}

impl TextLayout {
    /// Where the first line begins in its box.
    fn start(&self, boxed: &Boxed) -> f32 {
        let text = boxed.node.text.as_ref();
        let inset = text.is_some_and(|text| text.options.inset);
        boxed.border.top + if inset { boxed.padding.top } else { 0. }
    }

    fn height(&self) -> f32 {
        self.flow.size().1
    }

    /// Keep the lines above `at`, measured from the first one, and return the
    /// others.
    fn cut(&mut self, at: f32, scissors: &mut Scissors) -> Self {
        let mut below: Vec<Paragraph> = Vec::new();
        // Where what is below begins: a line that is cut goes there as a whole.
        let (mut top, mut from) = (0., at);
        for mut paragraph in std::mem::take(&mut self.flow.paragraphs) {
            if !below.is_empty() {
                below.push(paragraph);
                continue;
            }
            top += paragraph.space_before;
            let (mut bottom, mut kept) = (top, 0);
            for line in &paragraph.lines {
                if bottom + (line.skip + line.height) / 2. > at {
                    break;
                }
                bottom += line.height;
                kept += 1;
            }
            if kept == paragraph.lines.len() {
                self.flow.paragraphs.push(paragraph);
                top = bottom;
                continue;
            }
            if kept > 0 {
                let lines = paragraph.lines.split_off(kept);
                self.flow.paragraphs.push(Paragraph {
                    lines: std::mem::replace(&mut paragraph.lines, lines),
                    height: bottom - top,
                    ..paragraph
                });
                paragraph.first += kept;
                paragraph.height -= bottom - top;
            }
            // Less is left of the float that the line gets past.
            let line = &mut paragraph.lines[0];
            let less = (at - bottom).clamp(0., line.skip);
            line.skip -= less;
            line.height -= less;
            line.baseline -= less;
            paragraph.height -= less;
            from = at.min(bottom + less);
            paragraph.space_before = bottom + less - from;
            below.push(paragraph);
        }
        let mut floats = Vec::new();
        for mut float in std::mem::take(&mut self.flow.floats) {
            if float.top >= from - TOUCH {
                float.top = (float.top - from).max(0.);
                floats.push(float);
                continue;
            }
            if float.bottom() <= at + TOUCH {
                self.flow.floats.push(float);
                continue;
            }
            let height = at - float.top;
            if height > TOUCH {
                let from_top = height - float.boxed.margin.top;
                let mut boxed = (*float.boxed).clone();
                if from_top <= TOUCH {
                    // Only its margin is above.
                    boxed.margin.top = 0.;
                    float.height -= height;
                    float.top = 0.;
                    float.boxed = Rc::new(boxed);
                    floats.push(float);
                    continue;
                }
                if from_top >= boxed.height - TOUCH {
                    self.flow.floats.push(Float { height, ..float });
                    continue;
                }
                // It ends with the lines next to it.
                let spare = std::mem::take(&mut scissors.spare);
                let (first, rest) = scissors.cut(boxed, from_top);
                scissors.spare = spare;
                self.flow.floats.push(Float {
                    boxed: Rc::new(first),
                    height,
                    ..float
                });
                (float.boxed, float.height) = (Rc::new(rest), float.height - height);
            }
            float.top = (float.top - at).max(0.);
            floats.push(float);
        }
        Self {
            style: self.style.clone(),
            flow: Flow {
                paragraphs: below,
                floats,
            },
        }
    }
}

/// The boxes with columns that may go on over several pages, from top to bottom:
/// where their content begins and ends.
pub fn divisible(root: &Boxed) -> Vec<(f32, f32, Rc<Node>)> {
    fn walk(boxed: &Boxed, y: f32, found: &mut Vec<(f32, f32, Rc<Node>)>) {
        let node = &boxed.node;
        if node.columns.is_some() {
            let own = |key| node.props.get(key).is_some();
            let whole = node.props.str("pageBreak") == Some("avoid");
            if !own("height") && !own("maxHeight") && !whole {
                let top = y + boxed.border.top + boxed.padding.top;
                let bottom = y + boxed.height - boxed.border.bottom - boxed.padding.bottom;
                found.push((top, bottom, node.clone()));
            }
            return;
        }
        for child in &boxed.children {
            walk(child, y + child.y, found);
        }
    }
    let mut found = Vec::new();
    walk(root, 0., &mut found);
    found.sort_by(|a, b| a.0.total_cmp(&b.0));
    found
}
