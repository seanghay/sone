//! Choosing page breaks for a laid out document.
use crate::engine::layout::Boxed;

struct Pages {
    height: f32,
    /// Where the current page ends.
    end: f32,
    breaks: Vec<f32>,
}

impl Pages {
    fn last(&self) -> f32 {
        self.breaks.last().copied().unwrap_or(0.)
    }

    /// End the page at its natural height.
    fn next(&mut self) {
        self.breaks.push(self.end);
        self.end += self.height;
    }

    /// Advance until `y` is on the current page.
    fn reach(&mut self, y: f32) {
        while self.end < y {
            self.next();
        }
    }

    fn break_at(&mut self, y: f32) {
        if y > self.last() {
            self.breaks.push(y);
            self.end = y + self.height;
        }
    }

    fn walk(&mut self, parent: &Boxed, y: f32) {
        for child in &parent.children {
            let (top, bottom) = (y + child.y, y + child.y + child.height);
            let rule = child.node.props.str("pageBreak");
            if rule == Some("before") && top > 0. {
                self.reach(top);
                if top < self.end {
                    self.break_at(top);
                }
            }
            if bottom <= self.end {
                if rule == Some("after") {
                    self.break_at(bottom);
                }
                continue;
            }
            if let Some(text) = &child.text {
                // Between lines, so none is cut in half.
                let mut line_top = top + child.padding.top + child.border.top;
                for paragraph in &text.paragraphs {
                    // Break where the page ends if that is inside the space above
                    // a paragraph: there may be other content beside it.
                    let gap = line_top..line_top + paragraph.space_before;
                    if gap.contains(&self.end) {
                        self.break_at(self.end);
                    }
                    line_top = gap.end;
                    for line in &paragraph.lines {
                        let line_bottom = line_top + line.height;
                        if line_bottom > self.end {
                            self.break_at(line_top.floor());
                            // A line can be taller than a page.
                            self.reach(line_bottom);
                        }
                        line_top = line_bottom;
                    }
                }
            } else if rule == Some("avoid") || child.node.kind.is_leaf() {
                if top >= self.end {
                    while top >= self.end {
                        self.next();
                    }
                } else if child.height <= self.height {
                    self.next();
                }
                self.reach(bottom);
            } else {
                self.walk(child, top);
            }
            if rule == Some("after") {
                self.next();
            }
        }
    }
}

/// Offsets at which each page after the first begins.
pub fn breaks(root: &Boxed, height: f32) -> Vec<f32> {
    let mut pages = Pages {
        height,
        end: height,
        breaks: Vec::new(),
    };
    pages.walk(root, 0.);
    pages.breaks.sort_by(f32::total_cmp);
    // A line break just above an explicit break would leave a sliver of a page.
    let mut out: Vec<f32> = Vec::new();
    for at in pages.breaks {
        if out.last().is_none_or(|last| at - last > 20.) {
            out.push(at);
        }
    }
    out
}
