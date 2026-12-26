//! Borders and outlines: a width, a style and a colour for every side.
use skia_safe::{
    dash_path_effect, op,
    paint::{Cap, Join},
    Canvas, ClipOp, Color4f, ContourMeasureIter, Paint, Path, PathBuilder, PathFillType, PathOp,
    Point, Rect,
};

use super::{
    fill,
    shape::{self, Sides},
    stroke, BLACK,
};
use crate::{doc::Props, error::Result};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Line {
    None,
    Solid,
    Dashed,
    Dotted,
    Double,
}

impl Line {
    pub fn parse(name: &str) -> Option<Self> {
        Some(match name {
            "none" | "hidden" => Self::None,
            "solid" => Self::Solid,
            "dashed" => Self::Dashed,
            "dotted" => Self::Dotted,
            "double" => Self::Double,
            _ => return None,
        })
    }
}

/// The styles and colours of a border, clockwise from the top.
#[derive(Clone, Copy)]
pub struct Look {
    pub lines: [Line; 4],
    pub colors: [Color4f; 4],
}

impl Look {
    pub fn new(props: &Props) -> Result<Self> {
        let line = |key: &str| {
            let name = props.str(key);
            let line = name.map(|name| {
                Line::parse(name).ok_or_else(|| format!("Invalid border style {name:?}."))
            });
            line.transpose()
        };
        let mut look = Self {
            lines: [line("borderStyle")?.unwrap_or(Line::Solid); 4],
            colors: [props.color("borderColor")?.unwrap_or(BLACK); 4],
        };
        for (side, (style, color)) in SIDES.iter().enumerate() {
            if let Some(line) = line(style)? {
                look.lines[side] = line;
            }
            if let Some(color) = props.color(color)? {
                look.colors[side] = color;
            }
        }
        Ok(look)
    }
}

const SIDES: [(&str, &str); 4] = [
    ("borderTopStyle", "borderTopColor"),
    ("borderRightStyle", "borderRightColor"),
    ("borderBottomStyle", "borderBottomColor"),
    ("borderLeftStyle", "borderLeftColor"),
];

/// Lines around a box. Sides go clockwise from the top.
pub struct Border<'a> {
    pub props: &'a Props,
    pub area: Rect,
    /// How far outside the box they begin.
    pub outset: f32,
    pub widths: [f32; 4],
    pub look: Look,
    /// Whether corners may be cut instead of round.
    pub may_cut: bool,
}

/// Fit whole dashes on a line, by changing the gaps as Chrome does.
fn gap(length: f32, dash: f32, gap: f32, closed: bool) -> f32 {
    let available = if closed { length } else { length + gap };
    let fewer = (available / (dash + gap)).floor();
    let with = |dashes: f32| {
        let gaps = if closed { dashes } else { dashes - 1. };
        if gaps > 0. {
            (length - dashes * dash) / gaps
        } else {
            0.
        }
    };
    let (wide, narrow) = (with(fewer), with(fewer + 1.));
    if narrow <= 0. || (wide - gap).abs() < (narrow - gap).abs() {
        wide
    } else {
        narrow
    }
}

impl Border<'_> {
    fn visible(&self, side: usize) -> bool {
        self.widths[side] > 0. && self.look.lines[side] != Line::None
    }

    /// Whether two sides can be drawn as one.
    fn alike(&self, a: usize, b: usize) -> bool {
        (self.look.lines[a], self.look.colors[a]) == (self.look.lines[b], self.look.colors[b])
    }

    /// The outline at a depth into the border, where 0 is its outer edge and 1
    /// its inner one.
    fn at(&self, depth: f32) -> Path {
        let [top, right, bottom, left] = self.widths.map(|width| self.outset - width * depth);
        let by = Sides {
            top,
            right,
            bottom,
            left,
        };
        let size = (self.area.width(), self.area.height());
        shape::grown(self.props, size, by, self.may_cut)
            .with_offset((self.area.left, self.area.top))
    }

    /// The part of the border that belongs to a side. The corners are divided
    /// by the line from the outer corner to the inner one.
    fn part(&self, side: usize) -> [Point; 4] {
        let [top, right, bottom, left] = self.widths;
        let outer = self.area.with_outset((self.outset, self.outset));
        let reach = (outer.width() / (left + right)).min(outer.height() / (top + bottom));
        let corners = [
            (outer.left, outer.top, left, top),
            (outer.right, outer.top, -right, top),
            (outer.right, outer.bottom, -right, -bottom),
            (outer.left, outer.bottom, left, -bottom),
        ];
        let point = |corner: usize, reach: f32| {
            let (x, y, dx, dy) = corners[corner % 4];
            Point::new(x + dx * reach, y + dy * reach)
        };
        [
            point(side, 0.),
            point(side + 1, 0.),
            point(side + 1, reach),
            point(side, reach),
        ]
    }

    /// A line of equal width all around that needs no special care.
    fn is_plain(&self) -> bool {
        self.look.lines[0] == Line::Solid
            && (1..4).all(|side| self.alike(0, side) && self.widths[side] == self.widths[0])
    }

    pub fn draw(&self, canvas: &Canvas) {
        if (0..4).all(|side| !self.visible(side)) || self.area.is_empty() {
            return;
        }
        if self.is_plain() && self.outset == 0. {
            // Stroke at double width and clip away the outer half, which keeps
            // the border inside the box and follows its corners.
            let mut paint = stroke(self.look.colors[0], self.widths[0] * 2.);
            paint.set_stroke_join(Join::Round);
            let outline = self.at(0.);
            canvas.save();
            canvas.clip_path(&outline, ClipOp::Intersect, true);
            canvas.draw_path(&outline, &paint);
            canvas.restore();
            return;
        }
        let mut done = [false; 4];
        for side in 0..4 {
            if done[side] || !self.visible(side) {
                continue;
            }
            // Draw sides that look alike at once, so that no seam shows.
            let group: Vec<usize> = (side..4)
                .filter(|other| self.visible(*other) && self.alike(side, *other))
                .collect();
            group.iter().for_each(|side| done[*side] = true);
            canvas.save();
            if group.len() < 4 {
                let mut parts = PathBuilder::new();
                for side in &group {
                    parts.add_polygon(&self.part(*side), true);
                }
                canvas.clip_path(&parts.detach(), ClipOp::Intersect, true);
            }
            match self.look.lines[side] {
                // Thinner ones have no room for two lines.
                Line::Double if self.widths[side] >= 3. => {
                    self.ring(canvas, 0., 1. / 3., self.look.colors[side]);
                    self.ring(canvas, 2. / 3., 1., self.look.colors[side]);
                }
                Line::Dashed | Line::Dotted => self.dashes(canvas, &group),
                _ => self.ring(canvas, 0., 1., self.look.colors[side]),
            }
            canvas.restore();
        }
    }

    fn between(&self, from: f32, to: f32) -> Path {
        if self.widths.contains(&0.) {
            // Both outlines are the same along sides without a width, and some PDF
            // viewers draw a thin line there unless it is cut out.
            let rest = op(&self.at(from), &self.at(to), PathOp::Difference);
            if let Some(path) = rest {
                return path;
            }
        }
        let mut path = PathBuilder::new();
        path.add_path(&self.at(from), None);
        path.add_path(&self.at(to), None);
        path.detach().with_fill_type(PathFillType::EvenOdd)
    }

    fn ring(&self, canvas: &Canvas, from: f32, to: f32, color: Color4f) {
        canvas.draw_path(&self.between(from, to), &fill(color));
    }

    fn dashes(&self, canvas: &Canvas, sides: &[usize]) {
        let even = sides.len() == 4 && self.widths == [self.widths[0]; 4];
        if self.props.nums("cornerRadius").iter().any(|r| *r > 0.) {
            let middle = self.at(0.5);
            let once = &sides[..1];
            for side in if even { once } else { sides } {
                canvas.save();
                if !even {
                    let part = Path::polygon(&self.part(*side), true, None, None);
                    canvas.clip_path(&part, ClipOp::Intersect, true);
                    // The border gets thinner towards some of its corners.
                    canvas.clip_path(&self.between(0., 1.), ClipOp::Intersect, true);
                }
                let length: f32 = ContourMeasureIter::from_path(&middle, false, None)
                    .map(|contour| contour.length())
                    .sum();
                self.dashed(canvas, *side, &middle, length, true);
                canvas.restore();
            }
            return;
        }
        let outer = self.area.with_outset((self.outset, self.outset));
        for side in sides {
            let width = self.widths[*side];
            let half = width / 2.;
            // Dots have round ends that stick out of the line.
            let short = match self.look.lines[*side] {
                Line::Dotted => half,
                _ => 0.,
            };
            let (from, to) = match side {
                0 => (
                    (outer.left + short, outer.top + half),
                    (outer.right - short, outer.top + half),
                ),
                1 => (
                    (outer.right - half, outer.top + short),
                    (outer.right - half, outer.bottom - short),
                ),
                2 => (
                    (outer.left + short, outer.bottom - half),
                    (outer.right - short, outer.bottom - half),
                ),
                _ => (
                    (outer.left + half, outer.top + short),
                    (outer.left + half, outer.bottom - short),
                ),
            };
            let length = (to.0 - from.0) + (to.1 - from.1);
            let line = Path::line(from, to);
            self.dashed(canvas, *side, &line, length, false);
        }
    }

    fn dashed(&self, canvas: &Canvas, side: usize, path: &Path, length: f32, closed: bool) {
        let paint = stroke(self.look.colors[side], self.widths[side]);
        canvas.draw_path(
            path,
            &dashes(paint, self.look.lines[side], Some((length, closed))),
        );
    }
}

/// Make a stroke dashed or dotted. The gaps are fitted to a line of some length,
/// which may be closed.
pub fn dashes(mut paint: Paint, line: Line, fit: Option<(f32, bool)>) -> Paint {
    let width = paint.stroke_width();
    let (dash, space) = match line {
        Line::Dotted => {
            paint.set_stroke_cap(Cap::Round);
            (0., width * 2.)
        }
        // As in Chrome, thin lines have longer dashes.
        Line::Dashed if width >= 3. => (width * 2., width),
        Line::Dashed => (width * 3., width * 2.),
        _ => return paint,
    };
    let space = fit.map_or(space, |(length, closed)| gap(length, dash, space, closed));
    // Rounding must not push the last dot past the end.
    let space = if dash == 0. { space * 0.9999 } else { space };
    if space > 0. {
        paint.set_path_effect(dash_path_effect::new(&[dash, space], 0.));
    }
    paint
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dashes_fit_the_line() {
        // Three dashes and two gaps, or four and three.
        assert_eq!(gap(50., 10., 10., false), 10.);
        assert_eq!(gap(54., 10., 10., false), 12.);
        assert!((gap(66., 10., 10., false) - 26. / 3.).abs() < 1e-4);
        assert_eq!(gap(80., 10., 10., true), 10.);
        assert_eq!(gap(5., 10., 10., false), 0.);
    }
}
