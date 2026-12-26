//! CSS linear gradients, from the tree `css.rs` produces.
use serde_json::Value;
use skia_safe::{
    gradient::{self, shaders, Interpolation},
    Color4f, Point, Shader, TileMode,
};

use crate::engine::css::color::{self, parse_float};

#[derive(Clone, Copy)]
enum Length {
    Auto,
    Pixels(f32),
    Percent(f32),
}

#[derive(Clone)]
pub struct Gradient {
    repeating: bool,
    /// Degrees clockwise from "to top".
    angle: f32,
    stops: Vec<(Color4f, Length)>,
}

impl Gradient {
    /// `None` for radial gradients, which are not supported and are skipped.
    pub fn parse(value: &Value) -> Option<Self> {
        let repeating = match value.get("type")?.as_str()? {
            "linear-gradient" => false,
            "repeating-linear-gradient" => true,
            _ => return None,
        };
        let stops = value.get("colorStops")?.as_array()?.iter();
        Some(Self {
            repeating,
            angle: angle(value.get("orientation")),
            stops: stops.filter_map(stop).collect(),
        })
    }

    fn position(&self, index: usize, width: Option<f32>) -> f32 {
        match (&self.stops[index].1, width) {
            (Length::Auto, _) if self.stops.len() <= 1 => 0.,
            (Length::Auto, _) => index as f32 / (self.stops.len() - 1) as f32,
            (Length::Pixels(value), _) => *value,
            (Length::Percent(value), Some(width)) => value * width / 100.,
            (Length::Percent(value), None) => value / 100.,
        }
    }

    /// Colour stops along the gradient line, from 0 to 1.
    fn resolve(&self, width: f32) -> Vec<(f32, Color4f)> {
        let mut out: Vec<(f32, Color4f)> = Vec::new();
        if self.repeating {
            let positions: Vec<f32> = (0..self.stops.len())
                .map(|i| self.position(i, Some(width).filter(|w| *w != 0.)))
                .collect();
            let period = positions.last().copied().unwrap_or(0.);
            if period <= 0. || !period.is_finite() || width <= 0. {
                return out;
            }
            // More repeats than pixels cannot be seen, only paid for.
            let repeats = (width / period).round().min(width.ceil()) as usize;
            for repeat in 0..repeats {
                let start = period / width * repeat as f32;
                for (position, (color, _)) in positions.iter().zip(&self.stops) {
                    out.push((position / width + start, *color));
                }
            }
        } else {
            out.extend((0..self.stops.len()).map(|i| (self.position(i, None), self.stops[i].0)));
        }
        // Skia needs ascending stops; CSS clamps a stray one forward.
        let mut last = 0f32;
        for (position, _) in &mut out {
            *position = position.clamp(0., 1.).max(last);
            last = *position;
        }
        out
    }

    /// Start and end of the gradient line in a unit box.
    fn line(&self) -> (Point, Point) {
        let (sin, cos) = self.angle.to_radians().sin_cos();
        let half = (sin.abs() + cos.abs()) / 2.;
        let (dx, dy) = (sin * half, -cos * half);
        (
            Point::new(0.5 - dx, 0.5 - dy),
            Point::new(0.5 + dx, 0.5 + dy),
        )
    }

    pub fn shader(&self, x: f32, y: f32, width: f32, height: f32) -> Option<Shader> {
        let stops = self.resolve(width);
        if stops.is_empty() {
            return None;
        }
        let (positions, colors): (Vec<_>, Vec<_>) = stops.into_iter().unzip();
        let (start, end) = self.line();
        let place = |p: Point| Point::new(x + p.x * width, y + p.y * height);
        let colors = gradient::Colors::new(&colors, Some(&positions), TileMode::Clamp, None);
        shaders::linear_gradient(
            (place(start), place(end)),
            &gradient::Gradient::new(colors, Interpolation::default()),
            None,
        )
    }
}

fn angle(orientation: Option<&Value>) -> f32 {
    let Some(orientation) = orientation.filter(|o| o.is_object()) else {
        return 180.;
    };
    let value = orientation.get("value");
    if orientation.get("type").and_then(Value::as_str) != Some("directional") {
        let turn = match orientation.get("unit").and_then(Value::as_str) {
            Some("rad") => 180. / std::f32::consts::PI,
            Some("grad") => 0.9,
            Some("turn") => 360.,
            _ => 1.,
        };
        return value.and_then(crate::engine::doc::number).unwrap_or(180.) * turn;
    }
    let value = value.and_then(Value::as_str).unwrap_or("bottom");
    let has = |side| value.split_whitespace().any(|word| word == side);
    match (has("top"), has("right"), has("bottom"), has("left")) {
        (true, true, ..) => 45.,
        (_, true, true, _) => 135.,
        (_, _, true, true) => 225.,
        (true, _, _, true) => 315.,
        (true, ..) => 0.,
        (_, true, ..) => 90.,
        (.., true) => 270.,
        _ => 180.,
    }
}

fn stop(value: &Value) -> Option<(Color4f, Length)> {
    let raw = value.get("value")?;
    let color = match value.get("type")?.as_str()? {
        "hex" => color::parse(&format!("#{}", raw.as_str()?)),
        "literal" => color::parse(raw.as_str()?),
        function => {
            let args = match raw {
                Value::Array(parts) => parts
                    .iter()
                    .map(|p| p.as_str().map_or_else(|| p.to_string(), Into::into))
                    .collect::<Vec<String>>()
                    .join(","),
                other => other.as_str()?.into(),
            };
            // The parser drops the percent signs of hsl().
            color::parse(&format!("{function}({args})"))
        }
    };
    let length = value.get("length").filter(|l| l.is_object());
    let amount = length
        .and_then(|l| l.get("value"))
        .and_then(|v| match v {
            Value::String(s) => parse_float(s),
            other => crate::engine::doc::number(other),
        })
        .unwrap_or(0.);
    Some((
        color,
        match length.and_then(|l| l.get("type")).and_then(Value::as_str) {
            None => Length::Auto,
            Some("px") => Length::Pixels(amount),
            Some("%") => Length::Percent(amount),
            Some(_) => Length::Pixels(0.),
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn gradient(kind: &str, orientation: Value, stops: Value) -> Option<Gradient> {
        Gradient::parse(&json!({
            "type": kind, "orientation": orientation, "colorStops": stops
        }))
    }

    fn red_blue() -> Value {
        json!([{"type": "literal", "value": "red"}, {"type": "hex", "value": "0000ff"}])
    }

    #[test]
    fn spreads_stops_without_positions() {
        let stops = json!([
            {"type": "literal", "value": "red"},
            {"type": "literal", "value": "lime"},
            {"type": "literal", "value": "blue"},
        ]);
        let g = gradient("linear-gradient", Value::Null, stops).unwrap();
        let at: Vec<f32> = g.resolve(100.).iter().map(|s| s.0).collect();
        assert_eq!(at, [0., 0.5, 1.]);
    }

    #[test]
    fn stops_never_go_backwards() {
        let stops = json!([
            {"type": "literal", "value": "red", "length": {"type": "%", "value": "60"}},
            {"type": "literal", "value": "blue", "length": {"type": "%", "value": "20"}},
        ]);
        let g = gradient("linear-gradient", Value::Null, stops).unwrap();
        let at: Vec<f32> = g.resolve(100.).iter().map(|s| s.0).collect();
        assert_eq!(at, [0.6, 0.6]);
    }

    #[test]
    fn direction_keywords_work_in_either_order() {
        for (value, expected) in [("top", 0.), ("right top", 45.), ("top right", 45.)] {
            let g = gradient(
                "linear-gradient",
                json!({"type": "directional", "value": value}),
                red_blue(),
            );
            assert_eq!(g.unwrap().angle, expected);
        }
        let g = gradient(
            "linear-gradient",
            json!({"type": "angular", "value": "90"}),
            red_blue(),
        )
        .unwrap();
        let (start, end) = g.line();
        assert!((start.x).abs() < 1e-6 && (end.x - 1.).abs() < 1e-6);
    }

    #[test]
    fn repeats_across_the_box() {
        let stops = json!([
            {"type": "literal", "value": "red", "length": {"type": "px", "value": "0"}},
            {"type": "literal", "value": "blue", "length": {"type": "px", "value": "25"}},
        ]);
        let g = gradient("repeating-linear-gradient", Value::Null, stops).unwrap();
        assert_eq!(g.resolve(100.).len(), 8);
        assert!(g.resolve(0.).is_empty());
    }

    #[test]
    fn radial_gradients_are_skipped() {
        assert!(gradient("radial-gradient", Value::Null, red_blue()).is_none());
    }
}
