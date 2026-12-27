//! CSS `clip-path` shapes, and SVG paths.
use skia_safe::{utils::parse_path, Matrix, Path, PathBuilder, PathFillType, RRect, Rect};

use super::{
    color::{split, words},
    length::{Length, Position},
};
use crate::error::Result;

/// The radius of a circle or an ellipse.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Reach {
    ClosestSide,
    FarthestSide,
    Length(Length),
}

#[derive(Clone, Debug)]
pub enum Clip {
    /// In pixels from the top left of the box.
    Path(Path),
    Circle(Reach, Position),
    Ellipse(Reach, Reach, Position),
    /// Distances from the top, right, bottom and left, and the corner radii
    /// clockwise from the top left.
    Inset([Length; 4], [Length; 4]),
    Polygon(PathFillType, Vec<[Length; 2]>),
}

/// One to four values, as in `margin`.
fn four(text: &str) -> Option<[Length; 4]> {
    let list: Option<Vec<Length>> = words(text).into_iter().map(Length::read).collect();
    Some(match list?[..] {
        [all] => [all; 4],
        [y, x] => [y, x, y, x],
        [top, x, bottom] => [top, x, bottom, x],
        [top, right, bottom, left] => [top, right, bottom, left],
        _ => return None,
    })
}

fn reach(word: &str) -> Option<Reach> {
    Some(match word {
        "closest-side" => Reach::ClosestSide,
        "farthest-side" => Reach::FarthestSide,
        _ => Reach::Length(Length::read(word)?),
    })
}

/// The text before and after a word.
fn around<'a>(text: &'a str, word: &str) -> (&'a str, Option<&'a str>) {
    if let Some(rest) = text.strip_prefix(word).filter(|r| r.starts_with(' ')) {
        return ("", Some(rest));
    }
    match text.split_once(&format!(" {word} ")) {
        Some((before, after)) => (before, Some(after)),
        None => (text, None),
    }
}

impl Clip {
    fn read(text: &str) -> Option<Self> {
        let text = text.trim();
        let svg = |source: &str| parse_path::from_svg(source).filter(|path| !path.is_empty());
        let Some((name, args)) = text.strip_suffix(')').and_then(|t| t.split_once('(')) else {
            return svg(text).map(Self::Path);
        };
        if name.eq_ignore_ascii_case("path") {
            let source = args.trim().trim_matches(['"', '\'']);
            return svg(source).map(Self::Path);
        }
        let args = args.trim().to_ascii_lowercase();
        let at = |at: Option<&str>| at.map_or(Some(Position::CENTER), Position::read);
        Some(match name.to_ascii_lowercase().as_str() {
            "circle" => {
                let (size, position) = around(&args, "at");
                let radius = match words(size)[..] {
                    [] => Reach::ClosestSide,
                    [radius] => reach(radius)?,
                    _ => return None,
                };
                Self::Circle(radius, at(position)?)
            }
            "ellipse" => {
                let (size, position) = around(&args, "at");
                let (x, y) = match words(size)[..] {
                    [] => (Reach::ClosestSide, Reach::ClosestSide),
                    [x, y] => (reach(x)?, reach(y)?),
                    _ => return None,
                };
                Self::Ellipse(x, y, at(position)?)
            }
            "inset" => {
                let (sides, radii) = around(&args, "round");
                let radii = radii.map_or(Some([Length::default(); 4]), four)?;
                Self::Inset(four(sides)?, radii)
            }
            "polygon" => {
                let mut points = split(&args, |c| c == ',');
                let fill = match points.first()?.trim() {
                    "evenodd" => Some(PathFillType::EvenOdd),
                    "nonzero" => Some(PathFillType::Winding),
                    _ => None,
                };
                if fill.is_some() {
                    points.remove(0);
                }
                let point = |text: &str| match words(text)[..] {
                    [x, y] => Some([Length::read(x)?, Length::read(y)?]),
                    _ => None,
                };
                let points: Option<Vec<_>> = points.into_iter().map(point).collect();
                let points = points.filter(|points| points.len() > 2)?;
                Self::Polygon(fill.unwrap_or(PathFillType::Winding), points)
            }
            _ => return None,
        })
    }

    pub fn parse(text: &str) -> Result<Self> {
        Self::read(text).ok_or_else(|| format!("Invalid clip path {text:?}."))
    }

    /// The coordinates of an SVG path have no unit, so this many pixels are one.
    pub fn scaled(self, scale: f32) -> Self {
        match self {
            Self::Path(path) => Self::Path(path.with_transform(&Matrix::scale((scale, scale)))),
            other => other,
        }
    }

    /// The outline in a box of this size, with its top left at the origin.
    pub fn path(&self, (width, height): (f32, f32)) -> Path {
        let mut out = PathBuilder::new();
        let mut oval = |x: Reach, y: Reach, at: &Position, both: bool| {
            let center = (at.x.at(width), at.y.at(height));
            let side = |reach: Reach, center: f32, size: f32, basis: f32| match reach {
                Reach::ClosestSide => center.abs().min((size - center).abs()),
                Reach::FarthestSide => center.abs().max((size - center).abs()),
                Reach::Length(length) => length.at(basis).max(0.),
            };
            let (rx, ry) = if both {
                let basis = width.hypot(height) / std::f32::consts::SQRT_2;
                let (a, b) = (
                    side(x, center.0, width, basis),
                    side(x, center.1, height, basis),
                );
                let radius = match x {
                    Reach::FarthestSide => a.max(b),
                    _ => a.min(b),
                };
                (radius, radius)
            } else {
                (
                    side(x, center.0, width, width),
                    side(y, center.1, height, height),
                )
            };
            let (left, top) = (center.0 - rx, center.1 - ry);
            out.add_oval(Rect::from_xywh(left, top, rx * 2., ry * 2.), None, None);
        };
        match self {
            Self::Path(path) => return path.clone(),
            Self::Circle(radius, at) => oval(*radius, *radius, at, true),
            Self::Ellipse(x, y, at) => oval(*x, *y, at, false),
            Self::Inset([top, right, bottom, left], radii) => {
                let (left, top) = (left.at(width), top.at(height));
                let (right, bottom) = (width - right.at(width), height - bottom.at(height));
                if right > left && bottom > top {
                    let radii = radii.map(|r| (r.at(width).max(0.), r.at(height).max(0.)).into());
                    let rect = Rect::new(left, top, right, bottom);
                    out.add_rrect(RRect::new_rect_radii(rect, &radii), None, None);
                }
            }
            Self::Polygon(fill, points) => {
                for (index, [x, y]) in points.iter().enumerate() {
                    let point = (x.at(width), y.at(height));
                    match index {
                        0 => out.move_to(point),
                        _ => out.line_to(point),
                    };
                }
                out.close();
                return out.detach().with_fill_type(*fill);
            }
        }
        out.detach()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bounds(text: &str) -> [f32; 4] {
        let path = Clip::parse(text).unwrap().path((200., 100.));
        let r = path.compute_tight_bounds();
        [r.left, r.top, r.right, r.bottom].map(|v| (v * 10.).round() / 10.)
    }

    #[test]
    fn reads_every_shape() {
        assert_eq!(bounds("M0 0H10V20Z"), [0., 0., 10., 20.]);
        assert_eq!(bounds("path('M0 0H10V20Z')"), [0., 0., 10., 20.]);
        assert_eq!(bounds("circle()"), [50., 0., 150., 100.]);
        assert_eq!(bounds("circle(10px at 20px 30%)"), [10., 20., 30., 40.]);
        assert_eq!(
            bounds("circle(farthest-side at left top)"),
            [-200., -200., 200., 200.]
        );
        assert_eq!(bounds("ellipse(25% 1in)"), [50., -46., 150., 146.]);
        assert_eq!(bounds("ELLIPSE()"), [0., 0., 200., 100.]);
        assert_eq!(bounds("inset(10px)"), [10., 10., 190., 90.]);
        assert_eq!(bounds("inset(10% 0 round 8px)"), [0., 10., 200., 90.]);
        assert_eq!(bounds("inset(1px 2px 3px 4px)"), [4., 1., 198., 97.]);
        assert_eq!(
            bounds("polygon(50% 0, 100% 100%, 0 calc(100% - 10px))"),
            [0., 0., 200., 100.]
        );
        let star = Clip::parse("polygon(evenodd, 0 0, 9px 0, 0 9px)").unwrap();
        assert_eq!(star.path((9., 9.)).fill_type(), PathFillType::EvenOdd);
    }

    #[test]
    fn insets_that_meet_leave_nothing() {
        let path = Clip::parse("inset(60%)").unwrap().path((200., 100.));
        assert!(path.is_empty());
    }

    #[test]
    fn rejects_nonsense() {
        for bad in [
            "",
            "hello",
            "circle",
            "circle(1px 2px)",
            "circle(at)",
            "ellipse(1px)",
            "inset()",
            "inset(1px round)",
            "polygon(0 0, 1px 1px)",
            "polygon(0, 1px, 2px)",
            "star(5)",
        ] {
            assert!(Clip::parse(bad).is_err(), "{bad}");
        }
    }
}
