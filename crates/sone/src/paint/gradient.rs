//! CSS gradients, from the tree `css/mod.rs` produces.
use std::f32::consts::SQRT_2;

use serde_json::Value;
use skia_safe::{
    gradient::{self, shaders, Interpolation},
    Color4f, Matrix, Point, Rect, Shader, TileMode,
};

use crate::{
    css::{
        color::{self, Color, Hue, Space},
        length::{Length, Position},
    },
    error::Result,
};

/// How far a radial gradient reaches.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Extent {
    ClosestSide,
    ClosestCorner,
    FarthestSide,
    FarthestCorner,
    Radius(Length),
    Radii(Length, Length),
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Shape {
    /// Degrees clockwise from "to top".
    Angle(f32),
    /// Towards a corner: right or left, and bottom or top, as 1 or -1.
    Corner(f32, f32),
    Radial {
        circle: bool,
        extent: Extent,
        at: Position,
    },
    Conic {
        from: f32,
        at: Position,
    },
}

#[derive(Clone, PartialEq, Debug)]
struct Stop {
    color: Color,
    /// None, one, or two for a band of one colour.
    at: Vec<Length>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Gradient {
    repeating: bool,
    shape: Shape,
    stops: Vec<Stop>,
    space: Space,
    hue: Hue,
}

/// Steps between two stops where Skia cannot mix the colours itself. Doing it
/// here gives the same result in PDF and SVG as in an image.
const STEPS: usize = 24;

fn text<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key)?.as_str()
}

impl Gradient {
    pub fn parse(value: &Value) -> Result<Self> {
        let invalid = || format!("Invalid gradient {value}.");
        let kind = text(value, "type").ok_or_else(invalid)?;
        let (repeating, name) = match kind.strip_prefix("repeating-") {
            Some(name) => (true, name),
            None => (false, kind),
        };
        let orientation = value.get("orientation").filter(|o| !o.is_null());
        let shape = match name {
            "linear-gradient" => linear(orientation)?,
            "radial-gradient" => radial(orientation)?,
            "conic-gradient" => conic(orientation)?,
            _ => return Err(invalid()),
        };
        let conic = matches!(shape, Shape::Conic { .. });
        let stops = value.get("colorStops").and_then(Value::as_array);
        let stops = stops.ok_or_else(invalid)?.iter();
        let stops: Vec<Stop> = stops.map(|s| stop(s, conic)).collect::<Result<_>>()?;
        if stops.is_empty() {
            return Err(invalid());
        }
        let (space, hue) = match text(value, "interpolation") {
            Some(method) => color::interpolation(method)
                .ok_or_else(|| format!("Invalid gradient color space {method:?}."))?,
            None if stops.iter().all(|stop| stop.color.legacy) => (Space::Srgb, Hue::Shorter),
            None => (Space::Oklab, Hue::Shorter),
        };
        Ok(Self {
            repeating,
            shape,
            stops,
            space,
            hue,
        })
    }

    /// Where each colour goes, as a fraction of a line `length` pixels long.
    fn resolve(&self, length: f32) -> Vec<(f32, Color4f)> {
        let mut placed: Vec<(Option<f32>, Color)> = Vec::new();
        for stop in &self.stops {
            if stop.at.is_empty() {
                placed.push((None, stop.color));
            }
            for at in &stop.at {
                let share = if at.px == 0. { 0. } else { at.px / length };
                placed.push((Some(at.percent + share), stop.color));
            }
        }
        // CSS: the ends default to 0 and 1, a stop never goes back, and those
        // without a place are spread between their neighbours.
        let last = placed.len() - 1;
        placed[0].0.get_or_insert(0.);
        if last > 0 {
            placed[last].0.get_or_insert(1.);
        }
        let mut furthest = f32::MIN;
        for at in placed.iter_mut().filter_map(|(at, _)| at.as_mut()) {
            furthest = furthest.max(*at);
            *at = furthest;
        }
        let mut before = 0;
        for index in 1..=last {
            let Some(end) = placed[index].0 else { continue };
            let start = placed[before].0.unwrap_or(0.);
            for between in before + 1..index {
                let share = (between - before) as f32 / (index - before) as f32;
                placed[between].0 = Some(start + (end - start) * share);
            }
            before = index;
        }

        let mut out: Vec<(f32, Color4f)> = Vec::with_capacity(placed.len());
        for (index, (at, color)) in placed.iter().enumerate() {
            let at = at.unwrap_or(0.);
            if let Some((from, start)) = index.checked_sub(1).map(|i| &placed[i]) {
                let from = from.unwrap_or(0.);
                // Skia mixes opaque sRGB the way CSS does.
                let plain = self.space == Space::Srgb && start.alpha == color.alpha;
                if !plain && at > from {
                    for step in 1..STEPS {
                        let share = step as f32 / STEPS as f32;
                        let mixed = start.mix(*color, share.into(), self.space, self.hue);
                        out.push((from + (at - from) * share, mixed.resolve()));
                    }
                }
            }
            out.push((at, color.resolve()));
        }
        out
    }

    /// The ends of a linear gradient's line, which is as long as it takes for
    /// the first and last colours to reach the corners.
    fn line(&self, area: Rect) -> (Point, Point) {
        let (width, height) = (area.width(), area.height());
        let (x, y) = match self.shape {
            Shape::Corner(right, down) => {
                // The middle colour runs through the other two corners.
                let size = width.hypot(height);
                (right * height / size, down * width / size)
            }
            Shape::Angle(degrees) => {
                let (sin, cos) = degrees.to_radians().sin_cos();
                (sin, -cos)
            }
            _ => (0., 1.),
        };
        let half = ((width * x).abs() + (height * y).abs()) / 2.;
        let reach = Point::new(x * half, y * half);
        (area.center() - reach, area.center() + reach)
    }

    pub fn is_repeating(&self) -> bool {
        self.repeating
    }

    pub fn is_radial(&self) -> bool {
        matches!(self.shape, Shape::Radial { .. })
    }

    /// Whether SVG has gradients of this shape.
    pub fn is_vector(&self) -> bool {
        !matches!(self.shape, Shape::Conic { .. })
    }

    pub fn shader(&self, area: Rect) -> Option<Shader> {
        if area.is_empty() {
            return None;
        }
        match self.shape {
            Shape::Angle(_) | Shape::Corner(..) => {
                let (start, end) = self.line(area);
                let line = end - start;
                let (stops, low, high, tile) = self.window(line.length());
                let along = |at: f32| start + Point::new(line.x * at, line.y * at);
                with(&stops, tile, |gradient| {
                    shaders::linear_gradient((along(low), along(high)), gradient, None)
                })
            }
            Shape::Radial { circle, extent, at } => {
                let (x, y) = (at.x.at(area.width()), at.y.at(area.height()));
                let (rx, ry) = radii(circle, extent, (x, y), (area.width(), area.height()));
                if !(rx > 0. && ry > 0.) {
                    // Everything is past the end.
                    return solid(self.stops.last()?.color.resolve());
                }
                let center = Point::new(area.left + x, area.top + y);
                let (mut stops, mut low, mut high, tile) = self.window(rx);
                if low < 0. {
                    if self.repeating {
                        let turns = (-low / (high - low)).ceil();
                        let period = high - low;
                        (low, high) = (low + turns * period, high + turns * period);
                    } else {
                        (stops, low, high) = from_zero(&stops, low, high);
                    }
                }
                let mut matrix = Matrix::translate(center);
                matrix.pre_scale((1., ry / rx), None);
                matrix.pre_translate(-center);
                with(&stops, tile, |gradient| {
                    shaders::two_point_conical_gradient(
                        (center, low * rx),
                        (center, high * rx),
                        gradient,
                        Some(&matrix),
                    )
                })
            }
            Shape::Conic { from, at } => {
                let center = Point::new(
                    area.left + at.x.at(area.width()),
                    area.top + at.y.at(area.height()),
                );
                let (stops, low, high, tile) = self.window(1.);
                // Skia starts on the right, CSS at the top.
                let matrix = Matrix::rotate_deg_pivot(from - 90., center);
                with(&stops, tile, |gradient| {
                    let angles = (low * 360., high * 360.);
                    shaders::sweep_gradient(center, angles, gradient, Some(&matrix))
                })
            }
        }
    }

    /// Stops from 0 to 1, and the part of the line they cover. Skia extends or
    /// repeats them from there.
    fn window(&self, length: f32) -> (Vec<(f32, Color4f)>, f32, f32, TileMode) {
        let mut stops = self.resolve(length);
        let (low, high) = (stops[0].0, stops[stops.len() - 1].0);
        if high - low > 1e-6 {
            for (at, _) in &mut stops {
                *at = ((*at - low) / (high - low)).clamp(0., 1.);
            }
            let tile = match self.repeating {
                true => TileMode::Repeat,
                false => TileMode::Clamp,
            };
            return (stops, low, high, tile);
        }
        // All in one place: the first colour before it and the last after it.
        // Repeating that endlessly leaves only the last.
        let last = stops[stops.len() - 1];
        if self.repeating {
            return (vec![(0., last.1), (1., last.1)], 0., 1., TileMode::Clamp);
        }
        let first = stops[0];
        let edge = vec![(0., first.1), (0., last.1), (1., last.1)];
        (edge, low, low + 1., TileMode::Clamp)
    }
}

fn with(
    stops: &[(f32, Color4f)],
    tile: TileMode,
    make: impl FnOnce(&gradient::Gradient) -> Option<Shader>,
) -> Option<Shader> {
    let (positions, colors): (Vec<_>, Vec<_>) = stops.iter().copied().unzip();
    let colors = gradient::Colors::new(&colors, Some(&positions), tile, None);
    make(&gradient::Gradient::new(colors, Interpolation::default()))
}

fn solid(color: Color4f) -> Option<Shader> {
    let stops = [(0., color), (1., color)];
    with(&stops, TileMode::Clamp, |gradient| {
        shaders::linear_gradient((Point::new(0., 0.), Point::new(1., 0.)), gradient, None)
    })
}

/// Cut off what is before the centre, as there are no negative radii.
fn from_zero(stops: &[(f32, Color4f)], low: f32, high: f32) -> (Vec<(f32, Color4f)>, f32, f32) {
    if high <= 0. {
        let last = stops[stops.len() - 1].1;
        return (vec![(0., last), (1., last)], 0., 1.);
    }
    let zero = -low / (high - low);
    let after = stops.iter().position(|(at, _)| *at > zero).unwrap_or(0);
    let ((from, a), (to, b)) = (stops[after.saturating_sub(1)], stops[after]);
    let share = if to > from {
        (zero - from) / (to - from)
    } else {
        1.
    };
    let mix = |a: f32, b: f32| a + (b - a) * share;
    let first = Color4f::new(mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b), mix(a.a, b.a));
    let mut out = vec![(0., first)];
    let rest = stops[after..].iter();
    out.extend(rest.map(|(at, color)| ((at - zero) / (1. - zero), *color)));
    (out, 0., high)
}

fn radii(
    circle: bool,
    extent: Extent,
    (x, y): (f32, f32),
    (width, height): (f32, f32),
) -> (f32, f32) {
    let (left, right) = (x.abs(), (width - x).abs());
    let (top, bottom) = (y.abs(), (height - y).abs());
    let near = (left.min(right), top.min(bottom));
    let far = (left.max(right), top.max(bottom));
    let even = |r: f32| (r, r);
    match (extent, circle) {
        (Extent::Radius(r), _) => even(r.at(width)),
        (Extent::Radii(x, y), _) => (x.at(width), y.at(height)),
        (Extent::ClosestSide, true) => even(near.0.min(near.1)),
        (Extent::FarthestSide, true) => even(far.0.max(far.1)),
        (Extent::ClosestCorner, true) => even(near.0.hypot(near.1)),
        (Extent::FarthestCorner, true) => even(far.0.hypot(far.1)),
        (Extent::ClosestSide, false) => near,
        (Extent::FarthestSide, false) => far,
        // The same proportions as to the sides, but reaching the corner.
        (Extent::ClosestCorner, false) => (near.0 * SQRT_2, near.1 * SQRT_2),
        (Extent::FarthestCorner, false) => (far.0 * SQRT_2, far.1 * SQRT_2),
    }
}

/// `{ value, unit }` or `{ type: unit, value }`.
fn degrees(value: &Value) -> Result<f32> {
    let unit = text(value, "unit")
        .or_else(|| text(value, "type").filter(|kind| *kind != "angular"))
        .unwrap_or("deg");
    let amount = match value.get("value") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(number)) => number.to_string(),
        _ => "180".into(),
    };
    color::degrees(&format!("{amount}{unit}"))
        .map(|degrees| degrees as f32)
        .ok_or_else(|| format!("Invalid gradient angle \"{amount}{unit}\"."))
}

fn linear(orientation: Option<&Value>) -> Result<Shape> {
    let Some(orientation) = orientation else {
        return Ok(Shape::Angle(180.));
    };
    if text(orientation, "type") != Some("directional") {
        return Ok(Shape::Angle(degrees(orientation)?));
    }
    let value = text(orientation, "value").unwrap_or("bottom");
    let value = value.to_ascii_lowercase();
    let has = |side| value.split_whitespace().any(|word| word == side);
    Ok(
        match (has("top"), has("right"), has("bottom"), has("left")) {
            (true, true, ..) => Shape::Corner(1., -1.),
            (_, true, true, _) => Shape::Corner(1., 1.),
            (_, _, true, true) => Shape::Corner(-1., 1.),
            (true, _, _, true) => Shape::Corner(-1., -1.),
            (true, ..) => Shape::Angle(0.),
            (_, true, ..) => Shape::Angle(90.),
            (.., true) => Shape::Angle(270.),
            _ => Shape::Angle(180.),
        },
    )
}

/// `{ type, value }` as CSS text.
fn css(value: &Value) -> Option<String> {
    let amount = match value.get("value")? {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => return None,
    };
    Some(match text(value, "type")? {
        "position-keyword" | "extent-keyword" => amount,
        "calc" => format!("calc({amount})"),
        unit => format!("{amount}{unit}"),
    })
}

/// `{ type: "position", value: { x, y } }`
fn position(value: Option<&Value>) -> Result<Position> {
    let Some(value) = value else {
        return Ok(Position::CENTER);
    };
    let part = |axis| value.get("value")?.get(axis).and_then(css);
    let parts: Vec<String> = [part("x"), part("y")].into_iter().flatten().collect();
    Position::parse(&parts.join(" "))
}

fn radial(orientation: Option<&Value>) -> Result<Shape> {
    let shape = match orientation {
        Some(Value::Array(list)) => list.first(),
        other => other,
    };
    let (mut circle, mut extent) = (false, Extent::FarthestCorner);
    let keyword = |name: &str| match name {
        "closest-side" | "contain" => Some(Extent::ClosestSide),
        "closest-corner" => Some(Extent::ClosestCorner),
        "farthest-side" => Some(Extent::FarthestSide),
        "farthest-corner" | "cover" => Some(Extent::FarthestCorner),
        _ => None,
    };
    let Some(shape) = shape else {
        return Ok(Shape::Radial {
            circle,
            extent,
            at: Position::CENTER,
        });
    };
    let name = text(shape, "value").unwrap_or("").to_ascii_lowercase();
    match text(shape, "type") {
        Some("extent-keyword") => {
            extent = keyword(&name).unwrap_or(extent);
        }
        Some("shape") => {
            circle = name == "circle";
            if let Some(style) = shape.get("style") {
                extent = match text(style, "type") {
                    Some("extent-keyword") => {
                        let name = text(style, "value").unwrap_or("").to_ascii_lowercase();
                        keyword(&name).unwrap_or(extent)
                    }
                    Some("position") => {
                        let part = |axis| {
                            let part = style.get("value")?.get(axis).and_then(css)?;
                            Some(Length::parse(&part))
                        };
                        match (part("x"), part("y")) {
                            (Some(x), Some(y)) => Extent::Radii(x?, y?),
                            _ => return Err("An ellipse needs two radii.".into()),
                        }
                    }
                    _ => Extent::Radius(Length::parse(&css(style).unwrap_or_default())?),
                };
            }
        }
        _ => {}
    }
    Ok(Shape::Radial {
        circle,
        extent,
        at: position(shape.get("at"))?,
    })
}

fn conic(orientation: Option<&Value>) -> Result<Shape> {
    let angle = orientation.and_then(|o| o.get("angle"));
    Ok(Shape::Conic {
        from: angle.map(degrees).transpose()?.unwrap_or(0.),
        at: position(orientation.and_then(|o| o.get("at")))?,
    })
}

fn stop(value: &Value, conic: bool) -> Result<Stop> {
    let invalid = || format!("Invalid gradient color {value}.");
    let raw = value.get("value").ok_or_else(invalid)?;
    let whole = || raw.as_str().ok_or_else(invalid);
    let color = match text(value, "type").ok_or_else(invalid)? {
        "hex" => Color::parse(&format!("#{}", whole()?))?,
        "literal" => Color::parse(whole()?)?,
        function => {
            let args = match raw {
                Value::Array(parts) => parts
                    .iter()
                    .map(|p| p.as_str().map_or_else(|| p.to_string(), Into::into))
                    .collect::<Vec<String>>()
                    .join(","),
                _ => whole()?.into(),
            };
            Color::parse(&format!("{function}({args})"))?
        }
    };
    let mut at = Vec::new();
    for key in ["length", "length2"] {
        let Some(length) = value.get(key).filter(|l| l.is_object()) else {
            continue;
        };
        let source = css(length).unwrap_or_default();
        at.push(match color::degrees(&source) {
            Some(degrees) if conic => Length::percent((degrees / 360.) as f32),
            _ => Length::parse(&source)?,
        });
    }
    Ok(Stop { color, at })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gradient(source: &str) -> Gradient {
        let tree = crate::css::gradients(source).unwrap();
        Gradient::parse(&tree[0]).unwrap()
    }

    fn places(source: &str, length: f32) -> Vec<f32> {
        gradient(source)
            .resolve(length)
            .iter()
            .map(|s| s.0)
            .collect()
    }

    #[test]
    fn spreads_stops_without_positions() {
        assert_eq!(
            places("linear-gradient(red, lime, blue)", 100.),
            [0., 0.5, 1.]
        );
        assert_eq!(
            places("linear-gradient(red, lime 25%, blue, red 75%, lime)", 100.),
            [0., 0.25, 0.5, 0.75, 1.]
        );
    }

    #[test]
    fn stops_never_go_backwards() {
        assert_eq!(
            places("linear-gradient(red 60%, blue 20%)", 100.),
            [0.6, 0.6]
        );
    }

    #[test]
    fn pixels_are_measured_along_the_line() {
        assert_eq!(
            places("linear-gradient(red 10px, blue 50px)", 100.),
            [0.1, 0.5]
        );
        assert_eq!(
            places("linear-gradient(red 25% 1in, blue calc(100% - 20px))", 200.),
            [0.25, 0.48, 0.9]
        );
    }

    #[test]
    fn lines_reach_the_corners() {
        let area = Rect::from_wh(200., 100.);
        let line = |source: &str| {
            let (a, b) = gradient(source).line(area);
            [a.x, a.y, b.x, b.y].map(|v| (v * 10.).round() / 10.)
        };
        assert_eq!(line("linear-gradient(red, blue)"), [100., 0., 100., 100.]);
        assert_eq!(
            line("linear-gradient(to left, red, blue)"),
            [200., 50., 0., 50.]
        );
        // As long as |200 sin 45| + |100 cos 45|.
        assert_eq!(
            line("linear-gradient(45deg, red, blue)"),
            [25., 125., 175., -25.]
        );
        // Across the diagonal from the bottom right to the top left.
        assert_eq!(
            line("linear-gradient(to top right, red, blue)"),
            [60., 130., 140., -30.]
        );
        assert_eq!(
            line("linear-gradient(to right top, red, blue)"),
            line("linear-gradient(to top right, red, blue)")
        );
    }

    #[test]
    fn measures_radial_gradients() {
        let size = (200., 100.);
        let radii = |source: &str| {
            let Shape::Radial { circle, extent, at } = gradient(source).shape else {
                panic!("{source}");
            };
            let center = (at.x.at(size.0), at.y.at(size.1));
            let (x, y) = super::radii(circle, extent, center, size);
            ((x * 10.).round() / 10., (y * 10.).round() / 10.)
        };
        assert_eq!(radii("radial-gradient(red, blue)"), (141.4, 70.7));
        assert_eq!(radii("radial-gradient(circle, red, blue)"), (111.8, 111.8));
        assert_eq!(
            radii("radial-gradient(closest-side, red, blue)"),
            (100., 50.)
        );
        assert_eq!(
            radii("radial-gradient(circle closest-side, red, blue)"),
            (50., 50.)
        );
        assert_eq!(
            radii("radial-gradient(farthest-side circle, red, blue)"),
            (100., 100.)
        );
        assert_eq!(radii("radial-gradient(30px, red, blue)"), (30., 30.));
        assert_eq!(
            radii("radial-gradient(circle 1in at left, red, blue)"),
            (96., 96.)
        );
        assert_eq!(
            radii("radial-gradient(50% 20px at 0 0, red, blue)"),
            (100., 20.)
        );
        assert_eq!(
            radii("radial-gradient(farthest-side at 25% 10px, red, blue)"),
            (150., 90.)
        );
        assert_eq!(
            radii("radial-gradient(circle closest-corner at right 30px bottom 40px, red, blue)"),
            (50., 50.)
        );
    }

    #[test]
    fn conic_stops_take_angles() {
        assert_eq!(
            places(
                "conic-gradient(from 45deg at 25% 75%, red 90deg, blue 0.5turn 75%)",
                1.
            ),
            [0.25, 0.5, 0.75]
        );
        let tree = crate::css::gradients("linear-gradient(red 90deg, blue)").unwrap();
        assert!(Gradient::parse(&tree[0]).is_err());
    }

    #[test]
    fn mixes_in_the_space_asked_for() {
        let middle = |source: &str| {
            let stops = gradient(source).resolve(100.);
            let c = stops[stops.len() / 2].1;
            [c.r, c.g, c.b, c.a].map(|v| (v * 255.).round())
        };
        // Skia mixes these itself, so there is nothing in between.
        assert_eq!(places("linear-gradient(red, blue)", 100.).len(), 2);
        assert_eq!(
            middle("linear-gradient(in hsl longer hue, red, blue)"),
            [0., 255., 0., 255.]
        );
        let oklab = middle("linear-gradient(in oklab, red, blue)");
        assert_eq!(
            middle("linear-gradient(to left in oklab, red, blue)"),
            oklab
        );
        assert_eq!(
            middle("linear-gradient(oklch(62.8% 0.25768 29.23), blue)")[3],
            255.
        );
        // Fading out keeps the colour.
        assert_eq!(
            middle("linear-gradient(red, transparent)"),
            [255., 0., 0., 128.]
        );
    }

    #[test]
    fn repeats_what_is_between_the_first_and_last_stop() {
        let g = gradient("repeating-linear-gradient(red 10px, blue 30px)");
        let (stops, low, high, tile) = g.window(100.);
        assert_eq!((low, high, tile), (0.1, 0.3, TileMode::Repeat));
        assert_eq!((stops[0].0, stops[1].0), (0., 1.));
        let (stops, ..) = gradient("repeating-linear-gradient(red 10px, blue 10px)").window(100.);
        assert_eq!(stops[0].1, Color4f::new(0., 0., 1., 1.));
    }

    #[test]
    fn every_shape_has_a_shader() {
        let area = Rect::from_xywh(10., 20., 200., 100.);
        for source in [
            "linear-gradient(red, blue)",
            "linear-gradient(red)",
            "linear-gradient(red 10px, blue 10px)",
            "repeating-linear-gradient(45deg, red -10px, blue 10px)",
            "radial-gradient(red -50%, blue)",
            "radial-gradient(red -50%, blue -20%)",
            "radial-gradient(0px, red, blue)",
            "repeating-radial-gradient(circle, red -30px, blue 10px)",
            "conic-gradient(red, blue)",
            "conic-gradient(red -90deg, blue 450deg)",
            "repeating-conic-gradient(red 0 15deg, blue 0 30deg)",
        ] {
            assert!(gradient(source).shader(area).is_some(), "{source}");
            assert!(gradient(source).shader(Rect::new_empty()).is_none());
        }
    }
}
