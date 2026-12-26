//! Parsing of CSS gradients and SVG path data.
//!
//! Gradients become the tree the `gradient-parser` package produced, because
//! `background()` and `color()` accept that tree directly and metadata reports
//! it.
pub mod color;

use serde_json::{json, Value};

use crate::engine::Result;

struct Scanner<'a> {
    rest: &'a str,
}

const SIDES: [&str; 12] = [
    "left top",
    "left bottom",
    "right top",
    "right bottom",
    "top left",
    "top right",
    "bottom left",
    "bottom right",
    "left",
    "right",
    "top",
    "bottom",
];
const POSITIONS: [&str; 5] = ["left", "center", "right", "top", "bottom"];
const EXTENTS: [&str; 6] = [
    "closest-side",
    "closest-corner",
    "farthest-side",
    "farthest-corner",
    "contain",
    "cover",
];
const LENGTHS: [&str; 9] = ["px", "em", "rem", "vw", "vh", "vmin", "vmax", "ch", "ex"];
const ANGLES: [&str; 4] = ["deg", "rad", "grad", "turn"];
const GRADIENTS: [&str; 6] = [
    "linear-gradient",
    "repeating-linear-gradient",
    "radial-gradient",
    "repeating-radial-gradient",
    "conic-gradient",
    "repeating-conic-gradient",
];

/// Length of the unsigned decimal at the start of `text`: `1`, `1.`, `.5`.
fn decimal(text: &str) -> usize {
    let digits = |s: &str| s.bytes().take_while(u8::is_ascii_digit).count();
    let whole = digits(text);
    if text[whole..].starts_with('.') {
        let fraction = digits(&text[whole + 1..]);
        if whole + fraction > 0 {
            return whole + 1 + fraction;
        }
        return 0;
    }
    whole
}

fn typed(kind: &str, value: &str) -> Value {
    json!({ "type": kind, "value": value })
}

impl<'a> Scanner<'a> {
    fn fail<T>(&self, message: &str) -> Result<T> {
        Err(format!("{}: {message}", self.rest))
    }

    fn space(&mut self) {
        self.rest = self.rest.trim_start();
    }

    fn take(&mut self, count: usize) -> &'a str {
        let (taken, rest) = self.rest.split_at(count);
        self.rest = rest;
        taken
    }

    fn eat(&mut self, token: &str) -> bool {
        self.word(token).is_some()
    }

    fn word(&mut self, token: &str) -> Option<&'a str> {
        self.space();
        let head = self.rest.get(..token.len())?;
        head.eq_ignore_ascii_case(token)
            .then(|| self.take(token.len()))
    }

    fn any(&mut self, tokens: &[&str]) -> Option<&'a str> {
        tokens.iter().find_map(|token| self.word(token))
    }

    /// A signed number directly followed by one of `units`.
    fn unit(&mut self, units: &[&'static str]) -> Option<(&'a str, &'static str)> {
        self.space();
        let sign = usize::from(self.rest.starts_with('-'));
        let count = decimal(&self.rest[sign..]);
        if count == 0 {
            return None;
        }
        let end = sign + count;
        let unit = units.iter().find(|u| self.rest[end..].starts_with(**u))?;
        let number = self.take(end);
        self.take(unit.len());
        Some((number, unit))
    }

    fn number(&mut self) -> Result<&'a str> {
        self.space();
        match decimal(self.rest) {
            0 => self.fail("Expected a number"),
            count => Ok(self.take(count)),
        }
    }

    fn close(&mut self) -> Result<()> {
        if self.eat(")") {
            Ok(())
        } else {
            self.fail("Missing )")
        }
    }

    fn open(&mut self) -> Result<()> {
        if self.eat("(") {
            Ok(())
        } else {
            self.fail("Missing (")
        }
    }

    fn list(
        &mut self,
        mut item: impl FnMut(&mut Self) -> Result<Option<Value>>,
    ) -> Result<Vec<Value>> {
        let mut out = Vec::new();
        out.extend(item(self)?);
        while !out.is_empty() && self.eat(",") {
            match item(self)? {
                Some(value) => out.push(value),
                None => return self.fail("One extra comma"),
            }
        }
        Ok(out)
    }

    fn gradient(&mut self) -> Result<Option<Value>> {
        self.any(&["-webkit-", "-o-", "-ms-", "-moz-"]);
        let Some(kind) = GRADIENTS.iter().find(|name| self.eat(name)) else {
            return Ok(None);
        };
        self.open()?;
        let orientation = match () {
            _ if kind.ends_with("linear-gradient") => self.linear(),
            _ if kind.ends_with("radial-gradient") => self.radial()?,
            _ => self.conic()?,
        };
        if orientation.is_some() && !self.eat(",") {
            return self.fail("Missing comma before color stops");
        }
        let stops = self.list(|s| s.stop().map(Some))?;
        self.close()?;
        let mut out = json!({ "type": kind, "colorStops": stops });
        if let Some(orientation) = orientation {
            out["orientation"] = orientation;
        }
        Ok(Some(out))
    }

    fn linear(&mut self) -> Option<Value> {
        let before = self.rest;
        if self.eat("to ") {
            if let Some(side) = self.any(&SIDES) {
                return Some(typed("directional", side));
            }
            self.rest = before;
        }
        if let Some(side) = self.any(&POSITIONS) {
            return Some(typed("directional", side));
        }
        self.angle()
    }

    fn angle(&mut self) -> Option<Value> {
        let (value, unit) = self.unit(&ANGLES)?;
        Some(json!({ "type": "angular", "value": value, "unit": unit }))
    }

    fn conic(&mut self) -> Result<Option<Value>> {
        let mut out = json!({ "type": "conic" });
        let mut found = false;
        if self.eat("from") {
            let Some(angle) = self.angle() else {
                return self.fail("Missing angle after \"from\" in conic-gradient");
            };
            out["angle"] = angle;
            found = true;
        }
        if let Some(at) = self.at()? {
            out["at"] = at;
            found = true;
        }
        Ok(found.then_some(out))
    }

    fn radial(&mut self) -> Result<Option<Value>> {
        let Some(first) = self.shape()? else {
            return Ok(None);
        };
        let mut out = vec![first];
        let before = self.rest;
        if self.eat(",") {
            match self.shape()? {
                Some(next) => out.push(next),
                None => self.rest = before,
            }
        }
        Ok(Some(out.into()))
    }

    fn shape(&mut self) -> Result<Option<Value>> {
        let extent = |s: &mut Self| s.any(&EXTENTS).map(|e| typed("extent-keyword", e));
        let mut out = if let Some(name) = self.word("circle") {
            let mut circle = typed("shape", name);
            if let Some(style) = self.length().or_else(|| extent(self)) {
                circle["style"] = style;
            }
            circle
        } else if let Some(name) = self.word("ellipse") {
            let mut ellipse = typed("shape", name);
            if let Some(style) = self.positioning()?.or_else(|| extent(self)) {
                ellipse["style"] = style;
            }
            ellipse
        } else if let Some(extent) = extent(self) {
            extent
        } else {
            let keyword = self.at()?;
            let has_keyword = keyword.is_some();
            let position = match keyword {
                Some(at) => Some(at),
                None => self.positioning()?,
            };
            return Ok(position.map(|at| {
                let mut out = json!({ "type": "default-radial", "at": at });
                if has_keyword {
                    out["hasAtKeyword"] = true.into();
                }
                out
            }));
        };
        if let Some(at) = self.at()? {
            out["at"] = at;
        }
        Ok(Some(out))
    }

    fn at(&mut self) -> Result<Option<Value>> {
        if !self.eat("at") {
            return Ok(None);
        }
        match self.positioning()? {
            Some(position) => Ok(Some(position)),
            None => self.fail("Missing positioning value"),
        }
    }

    fn positioning(&mut self) -> Result<Option<Value>> {
        let (x, y) = (self.distance()?, self.distance()?);
        if x.is_none() && y.is_none() {
            return Ok(None);
        }
        let mut value = json!({});
        if let Some(x) = x {
            value["x"] = x;
        }
        if let Some(y) = y {
            value["y"] = y;
        }
        Ok(Some(json!({ "type": "position", "value": value })))
    }

    fn length(&mut self) -> Option<Value> {
        self.unit(&LENGTHS).map(|(value, unit)| typed(unit, value))
    }

    fn percent(&mut self) -> Option<&'a str> {
        self.unit(&["%"]).map(|(value, _)| value)
    }

    fn distance(&mut self) -> Result<Option<Value>> {
        if let Some(value) = self.percent() {
            return Ok(Some(typed("%", value)));
        }
        if let Some(side) = self.any(&POSITIONS) {
            return Ok(Some(typed("position-keyword", side)));
        }
        if self.eat("calc") {
            self.open()?;
            let mut depth = 1;
            for (at, c) in self.rest.char_indices() {
                depth += match c {
                    '(' => 1,
                    ')' => -1,
                    _ => 0,
                };
                if depth == 0 {
                    let content = self.take(at);
                    self.close()?;
                    return Ok(Some(typed("calc", content)));
                }
            }
            return self.fail("Missing closing parenthesis in calc() expression");
        }
        Ok(self.length())
    }

    fn stop(&mut self) -> Result<Value> {
        let Some(mut color) = self.color()? else {
            return self.fail("Expected color definition");
        };
        if let Some(length) = self.distance()? {
            color["length"] = length;
            if let Some(second) = self.distance()? {
                color["length2"] = second;
            }
        }
        Ok(color)
    }

    fn color(&mut self) -> Result<Option<Value>> {
        self.space();
        if let Some(rest) = self.rest.strip_prefix('#') {
            let count = rest.bytes().take_while(u8::is_ascii_hexdigit).count();
            if matches!(count, 3 | 4 | 6 | 8) {
                self.take(1);
                return Ok(Some(typed("hex", self.take(count))));
            }
            return Ok(None);
        }
        let count = self
            .rest
            .bytes()
            .take_while(u8::is_ascii_alphabetic)
            .count();
        let name = self.rest[..count].to_ascii_lowercase();
        let color = match name.as_str() {
            "" => return Ok(None),
            "rgb" | "rgba" => {
                self.take(count);
                self.open()?;
                self.channels(&name, "rgba", Self::number)?
            }
            "hsl" | "hsla" => {
                self.take(count);
                self.open()?;
                if self.percent().is_some() {
                    return self.fail(
                        "HSL hue value must be a number in degrees (0-360) or normalized \
                         (-360 to 360), not a percentage",
                    );
                }
                self.channels(&name, "hsla", |s| match s.percent() {
                    Some(value) => Ok(value),
                    None => s.fail("Expected percentage value for saturation and lightness in HSL"),
                })?
            }
            "var" => {
                self.take(count);
                self.open()?;
                self.space();
                let valid = |c: char| {
                    c.is_ascii_alphanumeric() || c.is_whitespace() || matches!(c, '-' | ',' | '#')
                };
                let end = self.rest.find(|c| !valid(c)).unwrap_or(self.rest.len());
                if !self.rest.starts_with("--") {
                    return self.fail("Expected a variable name");
                }
                typed("var", self.take(end))
            }
            _ => return Ok(Some(typed("literal", self.take(count)))),
        };
        self.close()?;
        Ok(Some(color))
    }

    /// Three channels and an optional alpha, split by commas or spaces.
    fn channels(
        &mut self,
        name: &str,
        with_alpha: &str,
        channel: impl Fn(&mut Self) -> Result<&'a str>,
    ) -> Result<Value> {
        let first = self.number()?;
        let commas = self.eat(",");
        let second = channel(self)?;
        if commas {
            self.eat(",");
        }
        let mut values = vec![first, second, channel(self)?];
        let mut name = name;
        if self.eat(if commas { "," } else { "/" }) {
            values.push(self.number()?);
            name = with_alpha;
        }
        Ok(json!({ "type": name, "value": values }))
    }
}

/// Parse a comma-separated list of CSS gradients.
pub fn gradients(source: &str) -> Result<Value> {
    let source = source.trim();
    let mut scanner = Scanner {
        rest: source.strip_suffix(';').unwrap_or(source),
    };
    let list = scanner.list(Scanner::gradient)?;
    if !scanner.rest.is_empty() {
        return scanner.fail("Invalid input not EOF");
    }
    Ok(list.into())
}

/// Numbers in SVG path data, which may run together as in `1-2.5.5`.
fn numbers(text: &str) -> Vec<f64> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let sign = usize::from(bytes[at] == b'-');
        let count = decimal(&text[at + sign..]);
        if count == 0 || !text.is_char_boundary(at) {
            at += 1;
            while !text.is_char_boundary(at) {
                at += 1;
            }
            continue;
        }
        let mut end = at + sign + count;
        if matches!(bytes.get(end), Some(b'e' | b'E')) {
            let signed = usize::from(matches!(bytes.get(end + 1), Some(b'-' | b'+')));
            let digits = &bytes[(end + 1 + signed).min(bytes.len())..];
            let count = digits.iter().take_while(|b| b.is_ascii_digit()).count();
            if count > 0 {
                end += 1 + signed + count;
            }
        }
        out.extend(text[at..end].parse::<f64>());
        at = end;
    }
    out
}

struct Bounds {
    min: (f64, f64),
    max: (f64, f64),
}

impl Bounds {
    fn add(&mut self, (x, y): (f64, f64)) {
        self.min = (self.min.0.min(x), self.min.1.min(y));
        self.max = (self.max.0.max(x), self.max.1.max(y));
    }
}

/// Bounds of a path's points and Bézier control points, as left, top, right and
/// bottom. This is looser than the ink, but it is what sizes `Path` nodes.
pub fn path_bounds(source: &str) -> Result<[f64; 4]> {
    let source = source.trim();
    let is_command = |c: char| "mzlhvcsqta".contains(c.to_ascii_lowercase());
    let ends_well = source.ends_with(|c: char| c.is_ascii_digit() || c == 'z' || c == 'Z');
    let starts_well = source.starts_with(is_command)
        && source[1..]
            .trim_start()
            .starts_with(|c: char| c.is_ascii_digit() || "-+.".contains(c));
    if source.len() <= 4 || !starts_well || !ends_well {
        return Err("String is not an SVG path.".into());
    }

    let mut bounds = Bounds {
        min: (f64::INFINITY, f64::INFINITY),
        max: (f64::NEG_INFINITY, f64::NEG_INFINITY),
    };
    let (mut at, mut start) = ((0f64, 0f64), (0f64, 0f64));
    // The last control point, and which kind of curve it belongs to.
    let mut control = (at, ' ');
    let mut rest = source;
    while let Some(command) = rest.chars().next() {
        let end = rest[1..].find(is_command).map_or(rest.len(), |i| i + 1);
        let values = numbers(&rest[1..end]);
        rest = &rest[end..];
        let relative = command.is_ascii_lowercase();
        let mut kind = command.to_ascii_uppercase();
        let count = match kind {
            'A' => 7,
            'C' => 6,
            'S' | 'Q' => 4,
            'L' | 'M' | 'T' => 2,
            'H' | 'V' => 1,
            _ => 0,
        };
        if values.len() < count || (count > 0 && values.len() % count != 0) {
            return Err("malformed path data".into());
        }
        if kind == 'Z' {
            at = start;
            bounds.add(at);
            control = (at, 'Z');
            continue;
        }
        for v in values.chunks_exact(count) {
            let origin = if relative { at } else { (0., 0.) };
            let point = |i: usize| (v[i] + origin.0, v[i + 1] + origin.1);
            let mirror = |kinds: &str| {
                if kinds.contains(control.1) {
                    (2. * at.0 - control.0 .0, 2. * at.1 - control.0 .1)
                } else {
                    at
                }
            };
            let mut quadratic = |c: (f64, f64), end: (f64, f64)| {
                for p in [at, end] {
                    bounds.add((p.0 / 3. + 2. / 3. * c.0, p.1 / 3. + 2. / 3. * c.1));
                }
            };
            let mut next_control = None;
            let next = match kind {
                'H' => (v[0] + origin.0, at.1),
                'V' => (at.0, v[0] + origin.1),
                'C' => {
                    bounds.add(point(0));
                    bounds.add(point(2));
                    next_control = Some(point(2));
                    point(4)
                }
                'S' => {
                    bounds.add(mirror("CS"));
                    bounds.add(point(0));
                    next_control = Some(point(0));
                    point(2)
                }
                'Q' => {
                    quadratic(point(0), point(2));
                    next_control = Some(point(0));
                    point(2)
                }
                'T' => {
                    let c = mirror("QT");
                    quadratic(c, point(0));
                    next_control = Some(c);
                    point(0)
                }
                'A' => {
                    arc(&mut bounds, at, v, point(5));
                    point(5)
                }
                _ => point(0),
            };
            bounds.add(next);
            control = (next_control.unwrap_or(next), kind);
            at = next;
            if kind == 'M' {
                start = at;
                // Further pairs after a move are lines.
                kind = 'L';
            }
        }
    }
    Ok([bounds.min.0, bounds.min.1, bounds.max.0, bounds.max.1])
}

/// Add the control points of an elliptical arc split into quarter turns.
fn arc(bounds: &mut Bounds, from: (f64, f64), v: &[f64], to: (f64, f64)) {
    use std::f64::consts::{FRAC_PI_2, TAU};
    let (mut rx, mut ry) = (v[0].abs(), v[1].abs());
    let (sin, cos) = v[2].to_radians().sin_cos();
    let (dx, dy) = ((from.0 - to.0) / 2., (from.1 - to.1) / 2.);
    let (px, py) = (cos * dx + sin * dy, cos * dy - sin * dx);
    if rx == 0. || ry == 0. || (px == 0. && py == 0.) {
        return;
    }
    let scale = (px / rx).powi(2) + (py / ry).powi(2);
    if scale > 1. {
        rx *= scale.sqrt();
        ry *= scale.sqrt();
    }
    let (large, sweep) = (v[3] != 0., v[4] != 0.);
    let divisor = (rx * py).powi(2) + (ry * px).powi(2);
    let ratio = (((rx * ry).powi(2) - divisor).max(0.) / divisor).sqrt();
    let ratio = if large == sweep { -ratio } else { ratio };
    let (cx, cy) = (ratio * rx / ry * py, -ratio * ry / rx * px);
    let middle = ((from.0 + to.0) / 2., (from.1 + to.1) / 2.);
    let start = ((py - cy) / ry).atan2((px - cx) / rx);
    let end = ((-py - cy) / ry).atan2((-px - cx) / rx);
    let mut turn = end - start;
    if !sweep && turn > 0. {
        turn -= TAU;
    }
    if sweep && turn < 0. {
        turn += TAU;
    }
    let steps = (turn.abs() / FRAC_PI_2 - 1e-7).ceil().max(1.);
    let step = turn / steps;
    let handle = 4. / 3. * (step / 4.).tan();
    let mut add = |x: f64, y: f64| {
        let (x, y) = (x * rx + cx, y * ry + cy);
        bounds.add((cos * x - sin * y + middle.0, sin * x + cos * y + middle.1));
    };
    for i in 0..steps as usize {
        let (s1, c1) = (start + step * i as f64).sin_cos();
        let (s2, c2) = (start + step * (i + 1) as f64).sin_cos();
        add(c1 - s1 * handle, s1 + c1 * handle);
        add(c2 + s2 * handle, s2 - c2 * handle);
        add(c2, s2);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_what_gradient_parser_did() {
        let parsed = gradients("linear-gradient(45deg, #f00 10%, rgba(0, 0, 255, .5) 20px, blue);");
        assert_eq!(
            parsed.unwrap(),
            json!([{
                "type": "linear-gradient",
                "orientation": { "type": "angular", "value": "45", "unit": "deg" },
                "colorStops": [
                    { "type": "hex", "value": "f00", "length": { "type": "%", "value": "10" } },
                    { "type": "rgba", "value": ["0", "0", "255", ".5"],
                      "length": { "type": "px", "value": "20" } },
                    { "type": "literal", "value": "blue" },
                ],
            }])
        );
    }

    #[test]
    fn accepts_lists_directions_and_radial() {
        let parsed = gradients(
            "linear-gradient(to top right, red, blue), \
             radial-gradient(circle at 50% 50%, hsl(10 20% 30% / 1), var(--x))",
        )
        .unwrap();
        assert_eq!(parsed[0]["orientation"]["value"], "top right");
        assert_eq!(
            parsed[1]["orientation"][0]["at"]["value"]["x"]["value"],
            "50"
        );
        assert_eq!(parsed[1]["colorStops"][0]["type"], "hsla");
    }

    #[test]
    fn rejects_nonsense() {
        for source in [
            "not-a-color",
            "linear-gradient(red",
            "linear-gradient(red,)",
            "#12345",
        ] {
            assert!(gradients(source).is_err(), "{source}");
        }
    }

    #[test]
    fn bounds_cover_control_points() {
        let bounds = |d| path_bounds(d).unwrap();
        assert_eq!(bounds("M0 0 L10 0 l0 10 z"), [0., 0., 10., 10.]);
        assert_eq!(bounds("M0,0C0,20 10,20 10,0"), [0., 0., 10., 20.]);
        assert_eq!(bounds("m5 5 10 0 0-3.5.5.5"), [5., 1.5, 15.5, 5.]);
        let [left, top, right, bottom] = bounds("M0 10A10 10 0 0 1 20 10");
        assert!((left).abs() < 1e-9 && (top).abs() < 1e-9);
        assert!((right - 20.).abs() < 1e-9 && (bottom - 10.).abs() < 1e-9);
        assert!(path_bounds("hello").is_err());
    }
}
