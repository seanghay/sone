//! Choosing page breaks for a laid out document. A page ends at the lowest
//! place that cuts through nothing that should stay whole.
use crate::layout::Boxed;

/// Less than anyone can see. Adding up heights is not exact.
const TOUCH: f32 = 0.1;
/// A page with less than this on it is not worth it.
const SLIVER: f32 = 20.;

/// How much something should stay whole, for when not everything can.
#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Need {
    /// The edge of a box and the line next to it.
    Edge,
    /// The rows of a grid.
    Low,
    /// `pageBreak("avoid")`
    Medium,
    /// Lines of text, photos and drawings.
    High,
}

struct Part {
    top: f32,
    bottom: f32,
    need: Need,
}

impl Part {
    fn covers(&self, y: f32) -> bool {
        self.top < y - TOUCH && self.bottom > y + TOUCH
    }
}

struct Pages {
    height: f32,
    parts: Vec<Part>,
    /// What is taller than a page and has to be cut.
    tall: Vec<Part>,
    /// The tops of boxes, where a page can start.
    tops: Vec<f32>,
    /// The bottoms of boxes that can be seen, which should not get lost.
    edges: Vec<(f32, f32)>,
    /// From `pageBreak("before")` and `"after"`.
    forced: Vec<f32>,
}

/// Whether a box shows something even without children.
fn is_visible(boxed: &Boxed) -> bool {
    let (node, border) = (&boxed.node, &boxed.border);
    let outline = node.effects.as_ref().and_then(|e| e.outline.as_ref());
    border.left + border.right + border.top + border.bottom > 0.
        || !node.background.is_empty()
        || !node.shadows.is_empty()
        || outline.is_some()
}

/// Whether it shows where a box ends, unlike a plain background.
fn has_end(boxed: &Boxed) -> bool {
    let node = &boxed.node;
    let outline = node.effects.as_ref().and_then(|e| e.outline.as_ref());
    boxed.border.bottom > 0.
        || outline.is_some()
        || !node.shadows.is_empty()
        || node.props.nums("cornerRadius").iter().any(|r| *r > 0.)
}

/// The first and the last thing in a box.
#[derive(Clone, Copy)]
struct Ends {
    first: (f32, f32),
    last: (f32, f32),
}

fn extend(ends: &mut Option<Ends>, other: Ends) {
    let ends = ends.get_or_insert(other);
    if other.first.0 < ends.first.0 {
        ends.first = other.first;
    }
    if other.last.1 > ends.last.1 {
        ends.last = other.last;
    }
}

impl Pages {
    fn new(height: f32) -> Self {
        Self {
            height,
            parts: Vec::new(),
            tall: Vec::new(),
            tops: Vec::new(),
            edges: Vec::new(),
            forced: Vec::new(),
        }
    }

    fn add(&mut self, top: f32, bottom: f32, need: Need) {
        let part = Part { top, bottom, need };
        if bottom - top <= self.height + TOUCH {
            self.parts.push(part);
        } else {
            self.tall.push(part);
        }
    }

    /// Something that is best kept whole.
    fn whole(&mut self, top: f32, bottom: f32, need: Need) -> Option<Ends> {
        self.add(top, bottom, need);
        let (first, last) = ((top, bottom), (top, bottom));
        Some(Ends { first, last })
    }

    fn walk(&mut self, parent: &Boxed, y: f32) -> Option<Ends> {
        let mut ends = None;
        for child in &parent.children {
            let (top, bottom) = (y + child.y, y + child.y + child.height);
            match child.node.props.str("pageBreak") {
                Some("before") => self.forced.push(top),
                Some("after") => self.forced.push(bottom),
                _ => {}
            }
            if let Some(other) = self.child(child, top, bottom) {
                extend(&mut ends, other);
            }
        }
        ends
    }

    fn child(&mut self, child: &Boxed, top: f32, bottom: f32) -> Option<Ends> {
        let avoid = child.node.props.str("pageBreak") == Some("avoid");
        if avoid && child.height <= self.height + TOUCH {
            return self.whole(top, bottom, Need::Medium);
        }
        let ends = self.inside(child, top, bottom);
        if child.children.is_empty() && child.text.is_none() {
            return ends;
        }
        self.tops.push(top);
        if !is_visible(child) {
            return ends;
        }
        // Plain padding at the end of a page is not worth another.
        let end = match has_end(child) {
            true => bottom,
            false => bottom - child.padding.bottom,
        };
        self.edges.push((top, end));
        let Ends { first, mut last } = ends?;
        // Neither end of a box is left behind on its own.
        if first.1 - top <= self.height + TOUCH {
            self.add(top, first.1, Need::Edge);
        }
        if has_end(child) {
            if bottom - last.0 <= self.height + TOUCH {
                self.add(last.0, bottom, Need::Edge);
            }
            last.1 = last.1.max(bottom);
        }
        let first = (top, first.1.max(top));
        Some(Ends { first, last })
    }

    /// What a box has in it, or the box itself if that is nothing.
    fn inside(&mut self, child: &Boxed, top: f32, bottom: f32) -> Option<Ends> {
        let mut ends = None;
        match &child.text {
            Some(text) if text.is_turned(&child.node) => {
                return self.whole(top, bottom, Need::High);
            }
            Some(text) => {
                let mut at = top + child.padding.top + child.border.top;
                for paragraph in &text.paragraphs {
                    at += paragraph.space_before;
                    for line in &paragraph.lines {
                        if let Some(line) = self.whole(at, at + line.height, Need::High) {
                            extend(&mut ends, line);
                        }
                        at += line.height;
                    }
                }
            }
            None if child.node.kind.is_leaf() => return self.whole(top, bottom, Need::High),
            None if child.children.is_empty() => {
                let shows = child.height > 0. && is_visible(child);
                return shows.then(|| self.whole(top, bottom, Need::High))?;
            }
            None => {
                for (start, end) in &child.rows {
                    if end - start <= self.height + TOUCH {
                        self.add(top + start, top + end, Need::Low);
                    }
                }
                ends = self.walk(child, top);
            }
        }
        ends
    }

    /// The lowest place on a page to end it at.
    fn cut(&self, start: f32) -> f32 {
        let limit = start + self.height;
        // Everything in `parts` is at most a page high.
        let from = self
            .parts
            .partition_point(|part| part.top < start - self.height - TOUCH);
        let to = self.parts.partition_point(|part| part.top < limit);
        let near = &self.parts[from..to];
        for least in [Need::Edge, Need::Low, Need::Medium, Need::High] {
            let mut at = limit;
            loop {
                let cuts = near.iter().filter(|p| p.need >= least && p.covers(at));
                let top = cuts.map(|part| part.top).fold(f32::INFINITY, f32::min);
                if top == f32::INFINITY {
                    // Whole pixels, for pages that are as high as their content.
                    let whole = at.floor();
                    return if whole > start { whole } else { at };
                }
                if top <= start + TOUCH {
                    break;
                }
                at = top;
            }
        }
        limit
    }

    /// Where the page after a cut begins: without what is left of a gap.
    fn next(&self, cut: f32) -> f32 {
        let from = self.parts.partition_point(|part| part.top < cut - TOUCH);
        let goes_on = |part: &Part| part.top <= cut && part.bottom > cut + TOUCH;
        let before = self.parts[..from].iter().rev();
        let mut before = before.take_while(|part| part.top >= cut - self.height - TOUCH);
        let ends = |edge: &&(f32, f32)| edge.0 < cut && edge.1 > cut + TOUCH;
        if before.any(goes_on) || self.tall.iter().any(goes_on) {
            return cut;
        }
        let tops = self.tops.iter().copied();
        let tops = tops.chain(self.tall.iter().map(|part| part.top));
        let tops = tops.chain(self.forced.iter().copied());
        let tops = tops.filter(|top| *top >= cut - TOUCH);
        let first = self.parts.get(from).map(|part| part.top);
        let next = tops.chain(first).fold(f32::INFINITY, f32::min);
        let edge = self.edges.iter().filter(ends).map(|edge| edge.1);
        if next == f32::INFINITY || edge.fold(f32::INFINITY, f32::min) < next {
            return cut;
        }
        next.floor().max(cut)
    }

    /// Where each page after the first begins, and where the last one ends.
    fn split(mut self, root_height: f32) -> Vec<f32> {
        self.parts.sort_by(|a, b| a.top.total_cmp(&b.top));
        self.forced.sort_by(f32::total_cmp);
        let bottoms = self.parts.iter().chain(&self.tall).map(|p| p.bottom);
        let bottoms = bottoms.chain(self.edges.iter().map(|edge| edge.1));
        let end = bottoms.fold(0f32, f32::max);

        let sliver = SLIVER.min(self.height / 2.);
        let (mut out, mut start) = (Vec::new(), 0f32);
        loop {
            let limit = start + self.height + TOUCH;
            // Just below another break, one would leave next to nothing on a page.
            let from = start + if start > 0. { sliver } else { 0. };
            let mut forced = self.forced.iter().copied().skip_while(|at| *at <= from);
            let next = match forced.next().filter(|at| *at < end - TOUCH) {
                Some(at) if at <= limit => at,
                _ if end <= limit => start,
                _ => self.next(self.cut(start)),
            };
            if next <= start {
                // What sticks out of the root only counts if it has a page anyway.
                let sticks_out = !out.is_empty() && end > root_height;
                out.push(if sticks_out { end } else { root_height });
                return out;
            }
            start = next;
            out.push(start);
        }
    }
}

/// Where each page after the first begins, and where the last one ends.
pub fn breaks(root: &Boxed, height: f32) -> Vec<f32> {
    let mut pages = Pages::new(height);
    pages.inside(root, 0., root.height);
    pages.split(root.height)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Small, repeatable random numbers.
    struct Dice(u32);

    impl Dice {
        fn roll(&mut self, from: f32, to: f32) -> f32 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 17;
            self.0 ^= self.0 << 5;
            from + (self.0 as f32 / u32::MAX as f32) * (to - from)
        }
    }

    fn need(dice: &mut Dice) -> Need {
        let all = [Need::Edge, Need::Low, Need::Medium, Need::High];
        all[dice.roll(0., 3.99) as usize]
    }

    /// The pages as (top, bottom), without the end of the last one.
    fn split(pages: Pages) -> Vec<(f32, f32)> {
        let (height, mut starts) = (pages.height, vec![0.]);
        starts.extend(pages.split(0.));
        starts.pop();
        let mut out = Vec::new();
        for (i, start) in starts.iter().enumerate() {
            let end = starts.get(i + 1).copied().unwrap_or(f32::INFINITY);
            assert!(end > *start, "{starts:?}");
            out.push((*start, end.min(start + height)));
        }
        out
    }

    #[test]
    fn nothing_is_lost_between_pages() {
        let mut dice = Dice(7);
        for _ in 0..4000 {
            let height = dice.roll(0.4, 300.);
            let mut pages = Pages::new(height);
            let mut all = Vec::new();
            for _ in 0..dice.roll(0., 40.) as usize {
                let top = dice.roll(0., 900.);
                let bottom = top + dice.roll(0., 1.).powi(3) * 500.;
                let need = need(&mut dice);
                pages.add(top, bottom, need);
                all.push((top, bottom));
                if dice.roll(0., 1.) < 0.1 {
                    pages.forced.push(dice.roll(0., 1000.));
                }
                if dice.roll(0., 1.) < 0.3 {
                    pages.tops.push(dice.roll(0., 1000.));
                }
            }
            let pages = split(pages);
            for (top, bottom) in all {
                let mut seen = top;
                for (start, end) in &pages {
                    if *start <= seen + TOUCH && *end > seen {
                        seen = *end;
                    }
                }
                assert!(
                    seen >= bottom - 2. * TOUCH,
                    "{top} {bottom} {height} {pages:?}"
                );
            }
        }
    }

    #[test]
    fn what_fits_on_a_page_is_not_cut() {
        let mut dice = Dice(11);
        for _ in 0..4000 {
            let height = dice.roll(20., 300.).floor();
            let mut pages = Pages::new(height);
            let (mut all, mut at) = (Vec::new(), 0.);
            for _ in 0..dice.roll(1., 40.) as usize {
                // Whole pixels, as pages begin at them.
                let bottom = at + dice.roll(1., height).floor();
                let need = need(&mut dice);
                pages.add(at, bottom, need);
                all.push((at, bottom));
                at = bottom + dice.roll(-30., 60.).max(0.).floor();
            }
            let pages = split(pages);
            for (top, bottom) in all {
                let whole = |page: &(f32, f32)| page.0 <= top && page.1 >= bottom;
                assert!(pages.iter().any(whole), "{top} {bottom} {height} {pages:?}");
            }
        }
    }

    #[test]
    fn the_weakest_rule_gives_way_first() {
        let cut = |parts: &[(f32, f32, Need)]| {
            let mut pages = Pages::new(100.);
            for (top, bottom, need) in parts {
                pages.add(*top, *bottom, *need);
            }
            pages.parts.sort_by(|a, b| a.top.total_cmp(&b.top));
            pages.cut(0.)
        };
        let line = (90., 110., Need::High);
        assert_eq!(cut(&[line, (60., 130., Need::Low)]), 60.);
        // Keeping the row together would leave the page empty.
        assert_eq!(
            cut(&[line, (0., 90., Need::High), (0., 95., Need::Low)]),
            90.
        );
        let overlapping = [(0., 95., Need::High), (50., 150., Need::Low), line];
        assert_eq!(cut(&overlapping), 100.);
    }
}
