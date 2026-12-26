//! CSS colours, as in CSS Color 4 and `color-mix()` from CSS Color 5.
use skia_safe::Color4f;

use crate::error::Result;

const BLACK: Color = Color::srgb(0., 0., 0., 1.);
const TRANSPARENT: Color = Color::srgb(0., 0., 0., 0.);

/// Leading number of a CSS term, as JavaScript's `parseFloat` reads it.
pub fn parse_float(value: &str) -> Option<f32> {
    let value = value.trim_start();
    let bytes = value.as_bytes();
    let digits = |mut at: usize| {
        while bytes.get(at).is_some_and(u8::is_ascii_digit) {
            at += 1;
        }
        at
    };
    let sign = usize::from(matches!(bytes.first(), Some(b'+' | b'-')));
    let whole = digits(sign);
    let mut end = whole;
    if bytes.get(end) == Some(&b'.') {
        end = digits(end + 1);
        if end == whole + 1 && whole == sign {
            return None;
        }
    } else if whole == sign {
        return None;
    }
    if matches!(bytes.get(end), Some(b'e' | b'E')) {
        let start = end + 1 + usize::from(matches!(bytes.get(end + 1), Some(b'+' | b'-')));
        let exponent = digits(start);
        if exponent > start {
            end = exponent;
        }
    }
    value[..end].parse().ok()
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Space {
    Srgb,
    SrgbLinear,
    DisplayP3,
    Hsl,
    Hwb,
    Lab,
    Lch,
    Oklab,
    Oklch,
    XyzD50,
    XyzD65,
}

/// Which way round to go between two hues.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Hue {
    #[default]
    Shorter,
    Longer,
    Increasing,
    Decreasing,
}

/// A colour in the space it was written in. NaN is a component that is missing,
/// as with `none`: it counts as zero, or as the other colour's when mixing.
#[derive(Clone, Copy, Debug)]
pub struct Color {
    pub space: Space,
    pub coords: [f64; 3],
    pub alpha: f64,
    /// From a syntax older than CSS Color 4, which gradients mix in sRGB.
    pub legacy: bool,
}

impl PartialEq for Color {
    fn eq(&self, other: &Self) -> bool {
        // NaN is not equal to itself, but a missing component is.
        let bits = |c: &Self| (c.coords.map(f64::to_bits), c.alpha.to_bits());
        (self.space, self.legacy, bits(self)) == (other.space, other.legacy, bits(other))
    }
}

type Triple = [f64; 3];

fn multiply(matrix: &[Triple; 3], [x, y, z]: Triple) -> Triple {
    matrix.map(|[a, b, c]| a * x + b * y + c * z)
}

fn linear(value: f64) -> f64 {
    let size = value.abs();
    let out = if size <= 0.04045 {
        size / 12.92
    } else {
        ((size + 0.055) / 1.055).powf(2.4)
    };
    out.copysign(value)
}

fn encoded(value: f64) -> f64 {
    let size = value.abs();
    let out = if size <= 0.0031308 {
        size * 12.92
    } else {
        1.055 * size.powf(1. / 2.4) - 0.055
    };
    out.copysign(value)
}

const RGB_TO_XYZ: [Triple; 3] = [
    [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
    [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
    [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];
const XYZ_TO_RGB: [Triple; 3] = [
    [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
    [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
    [
        0.05563007969699366,
        -0.20397695888897652,
        1.0569715142428786,
    ],
];
const P3_TO_XYZ: [Triple; 3] = [
    [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
    [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
    [0., 0.04511338185890264, 1.043944368900976],
];
const XYZ_TO_P3: [Triple; 3] = [
    [2.493496911941425, -0.9313836179191239, -0.40271078445071684],
    [
        -0.8294889695615747,
        1.7626640603183463,
        0.023624685841943577,
    ],
    [
        0.03584583024378447,
        -0.07617238926804182,
        0.9568845240076872,
    ],
];
const D65_TO_D50: [Triple; 3] = [
    [
        1.0479298208405488,
        0.022946793341019088,
        -0.05019222954313557,
    ],
    [
        0.029627815688159344,
        0.990434484573249,
        -0.01707382502938514,
    ],
    [
        -0.009243058152591178,
        0.015055144896577895,
        0.7518742899580008,
    ],
];
const D50_TO_D65: [Triple; 3] = [
    [
        0.9554734527042182,
        -0.023098536874261423,
        0.0632593086610217,
    ],
    [
        -0.028369706963208136,
        1.0099954580058226,
        0.021041398966943008,
    ],
    [
        0.012314001688319899,
        -0.020507696433477912,
        1.3303659366080753,
    ],
];
const WHITE_D50: Triple = [0.9642956764295677, 1., 0.8251046025104602];

fn oklab_from_linear(rgb: Triple) -> Triple {
    let lms = multiply(
        &[
            [0.4122214708, 0.5363325363, 0.0514459929],
            [0.2119034982, 0.6806995451, 0.1073969566],
            [0.0883024619, 0.2817188376, 0.6299787005],
        ],
        rgb,
    );
    multiply(
        &[
            [0.2104542553, 0.7936177850, -0.0040720468],
            [1.9779984951, -2.4285922050, 0.4505937099],
            [0.0259040371, 0.7827717662, -0.8086757660],
        ],
        lms.map(f64::cbrt),
    )
}

fn oklab_to_linear(lab: Triple) -> Triple {
    let lms = multiply(
        &[
            [1., 0.3963377774, 0.2158037573],
            [1., -0.1055613458, -0.0638541728],
            [1., -0.0894841775, -1.2914855480],
        ],
        lab,
    );
    multiply(
        &[
            [4.0767416621, -3.3077115913, 0.2309699292],
            [-1.2684380046, 2.6097574011, -0.3413193965],
            [-0.0041960863, -0.7034186147, 1.7076147010],
        ],
        lms.map(|v| v * v * v),
    )
}

const EPSILON: f64 = 216. / 24389.;
const KAPPA: f64 = 24389. / 27.;

fn lab_from_xyz(xyz: Triple) -> Triple {
    let f = |i: usize| {
        let v = xyz[i] / WHITE_D50[i];
        if v > EPSILON {
            v.cbrt()
        } else {
            (KAPPA * v + 16.) / 116.
        }
    };
    let (x, y, z) = (f(0), f(1), f(2));
    [116. * y - 16., 500. * (x - y), 200. * (y - z)]
}

fn lab_to_xyz([l, a, b]: Triple) -> Triple {
    let y = (l + 16.) / 116.;
    let (x, z) = (a / 500. + y, y - b / 200.);
    let f = |v: f64| {
        if v.powi(3) > EPSILON {
            v.powi(3)
        } else {
            (116. * v - 16.) / KAPPA
        }
    };
    let y = if l > KAPPA * EPSILON {
        y.powi(3)
    } else {
        l / KAPPA
    };
    [f(x) * WHITE_D50[0], y * WHITE_D50[1], f(z) * WHITE_D50[2]]
}

/// Lightness, a and b to lightness, chroma and hue. Greys have no hue.
fn polar([l, a, b]: Triple, grey: f64) -> Triple {
    let chroma = a.hypot(b);
    let hue = if chroma < grey {
        f64::NAN
    } else {
        b.atan2(a).to_degrees().rem_euclid(360.)
    };
    [l, chroma, hue]
}

fn cartesian([l, chroma, hue]: Triple) -> Triple {
    let (sin, cos) = hue.to_radians().sin_cos();
    [l, chroma * cos, chroma * sin]
}

/// Hue in degrees; saturation and lightness from 0 to 1.
fn hsl_to_srgb([hue, s, l]: Triple) -> Triple {
    let hue = hue.rem_euclid(360.);
    let a = s * l.min(1. - l);
    [0., 8., 4.].map(|n| {
        let k = (n + hue / 30.) % 12.;
        l - a * (k - 3.).min(9. - k).clamp(-1., 1.)
    })
}

fn hsl_from_srgb([r, g, b]: Triple) -> Triple {
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let (light, range) = ((max + min) / 2., max - min);
    if range < 1e-9 {
        return [f64::NAN, 0., light];
    }
    let hue = if max == r {
        (g - b) / range + if g < b { 6. } else { 0. }
    } else if max == g {
        (b - r) / range + 2.
    } else {
        (r - g) / range + 4.
    };
    [hue * 60., (max - light) / light.min(1. - light), light]
}

fn clean(coords: Triple) -> Triple {
    coords.map(|v| if v.is_nan() { 0. } else { v })
}

impl Color {
    const fn srgb(r: f64, g: f64, b: f64, alpha: f64) -> Self {
        Self {
            space: Space::Srgb,
            coords: [r, g, b],
            alpha,
            legacy: true,
        }
    }

    fn linear_srgb(&self) -> Triple {
        let c = clean(self.coords);
        let from_xyz = |xyz| multiply(&XYZ_TO_RGB, xyz);
        let from_lab = |lab| from_xyz(multiply(&D50_TO_D65, lab_to_xyz(lab)));
        match self.space {
            Space::SrgbLinear => c,
            Space::DisplayP3 => from_xyz(multiply(&P3_TO_XYZ, c.map(linear))),
            Space::Lab => from_lab(c),
            Space::Lch => from_lab(cartesian(c)),
            Space::Oklab => oklab_to_linear(c),
            Space::Oklch => oklab_to_linear(cartesian(c)),
            Space::XyzD50 => from_xyz(multiply(&D50_TO_D65, c)),
            Space::XyzD65 => from_xyz(c),
            Space::Srgb | Space::Hsl | Space::Hwb => self.encoded_srgb().map(linear),
        }
    }

    /// May be outside 0 to 1, for colours that sRGB does not have.
    fn encoded_srgb(&self) -> Triple {
        let c = clean(self.coords);
        match self.space {
            Space::Srgb => c,
            Space::Hsl => hsl_to_srgb(c),
            Space::Hwb => {
                let [hue, white, black] = c;
                if white + black >= 1. {
                    return [white / (white + black); 3];
                }
                hsl_to_srgb([hue, 1., 0.5]).map(|v| v * (1. - white - black) + white)
            }
            _ => self.linear_srgb().map(encoded),
        }
    }

    fn to(self, space: Space) -> Self {
        if self.space == space {
            return self;
        }
        let xyz = || multiply(&RGB_TO_XYZ, self.linear_srgb());
        let lab = || lab_from_xyz(multiply(&D65_TO_D50, xyz()));
        let coords = match space {
            Space::Srgb => self.encoded_srgb(),
            Space::SrgbLinear => self.linear_srgb(),
            Space::DisplayP3 => multiply(&XYZ_TO_P3, xyz()).map(encoded),
            Space::Hsl => hsl_from_srgb(self.encoded_srgb()),
            Space::Hwb => {
                let [r, g, b] = self.encoded_srgb();
                let hue = hsl_from_srgb([r, g, b])[0];
                [hue, r.min(g).min(b), 1. - r.max(g).max(b)]
            }
            Space::Lab => lab(),
            Space::Lch => polar(lab(), 0.0015),
            Space::Oklab => oklab_from_linear(self.linear_srgb()),
            Space::Oklch => polar(oklab_from_linear(self.linear_srgb()), 0.000004),
            Space::XyzD50 => multiply(&D65_TO_D50, xyz()),
            Space::XyzD65 => xyz(),
        };
        Self {
            space,
            coords,
            ..self
        }
    }

    /// In sRGB, by lowering the chroma of a colour outside it until it fits or
    /// nobody could tell. This is the method in CSS Color 4.
    pub fn resolve(self) -> Color4f {
        const JUST_NOTICEABLE: f64 = 0.02;
        const CLOSE: f64 = 0.0001;
        let out = |[r, g, b]: Triple| {
            let [r, g, b] = [r, g, b].map(|v| v.clamp(0., 1.) as f32);
            let alpha = if self.alpha.is_nan() { 0. } else { self.alpha };
            Color4f::new(r, g, b, alpha.clamp(0., 1.) as f32)
        };
        let fits = |rgb: Triple| rgb.iter().all(|v| (-CLOSE..=1. + CLOSE).contains(v));
        let rgb = self.encoded_srgb();
        if fits(rgb) {
            return out(rgb);
        }
        let mut color = self.to(Space::Oklch);
        color.coords = clean(color.coords);
        if color.coords[0] >= 1. {
            return out([1.; 3]);
        }
        if color.coords[0] <= 0. {
            return out([0.; 3]);
        }
        let clip = |color: &Color| {
            let clipped = color.encoded_srgb().map(|v| v.clamp(0., 1.));
            let [l, a, b] = oklab_from_linear(clipped.map(linear));
            let [l2, a2, b2] = cartesian(color.coords);
            let difference = ((l - l2).powi(2) + (a - a2).powi(2) + (b - b2).powi(2)).sqrt();
            (clipped, difference)
        };
        let (mut clipped, difference) = clip(&color);
        if difference < JUST_NOTICEABLE {
            return out(clipped);
        }
        let (mut low, mut high, mut low_fits) = (0., color.coords[1], true);
        while high - low > CLOSE {
            let chroma = (low + high) / 2.;
            color.coords[1] = chroma;
            if low_fits && fits(color.encoded_srgb()) {
                low = chroma;
                continue;
            }
            let difference;
            (clipped, difference) = clip(&color);
            if difference >= JUST_NOTICEABLE {
                high = chroma;
            } else if JUST_NOTICEABLE - difference < CLOSE {
                break;
            } else {
                low_fits = false;
                low = chroma;
            }
        }
        out(clipped)
    }

    /// The colour `amount` of the way from `self` to `other`.
    pub fn mix(self, other: Self, amount: f64, space: Space, hue: Hue) -> Self {
        let (from, to) = (self.to(space), other.to(space));
        let (mut a, mut b) = (from.coords, to.coords);
        let either = |a: &mut f64, b: &mut f64| match (a.is_nan(), b.is_nan()) {
            (true, false) => *a = *b,
            (false, true) => *b = *a,
            (true, true) => (*a, *b) = (0., 0.),
            _ => {}
        };
        for (a, b) in a.iter_mut().zip(&mut b) {
            either(a, b);
        }
        let (mut from_alpha, mut to_alpha) = (from.alpha, to.alpha);
        either(&mut from_alpha, &mut to_alpha);
        let angle = match space {
            Space::Hsl | Space::Hwb => Some(0),
            Space::Lch | Space::Oklch => Some(2),
            _ => None,
        };
        if let Some(i) = angle {
            let turn = (b[i] - a[i]).rem_euclid(360.);
            b[i] = a[i]
                + match hue {
                    Hue::Shorter if turn > 180. => turn - 360.,
                    Hue::Longer if turn > 0. && turn < 180. => turn - 360.,
                    Hue::Decreasing if turn > 0. => turn - 360.,
                    _ => turn,
                };
        }
        let between = |a: f64, b: f64| a + (b - a) * amount;
        let alpha = between(from_alpha, to_alpha);
        let mut coords = [0.; 3];
        for (i, out) in coords.iter_mut().enumerate() {
            // Colours count for as much as they are opaque, but hues do not.
            *out = if angle == Some(i) {
                between(a[i], b[i])
            } else if alpha > 0. {
                between(a[i] * from_alpha, b[i] * to_alpha) / alpha
            } else {
                between(a[i], b[i])
            };
        }
        Self {
            space,
            coords,
            alpha,
            legacy: false,
        }
    }

    pub fn parse(value: &str) -> Result<Self> {
        let key = value.trim().to_ascii_lowercase();
        read(&key).ok_or_else(|| format!("Invalid color {value:?}."))
    }
}

/// Split at `separator` outside parentheses.
pub fn split(text: &str, separator: impl Fn(char) -> bool) -> Vec<&str> {
    let (mut depth, mut start, mut out) = (0, 0, Vec::new());
    for (at, c) in text.char_indices() {
        match c {
            '(' => depth += 1,
            ')' => depth -= 1,
            c if depth == 0 && separator(c) => {
                out.push(text[start..at].trim());
                start = at + c.len_utf8();
            }
            _ => {}
        }
    }
    out.push(text[start..].trim());
    out
}

pub fn words(text: &str) -> Vec<&str> {
    let mut out = split(text, char::is_whitespace);
    out.retain(|word| !word.is_empty());
    out
}

/// A whole number, without anything after it.
fn number(text: &str) -> Option<f64> {
    let first = text.trim_start_matches(['+', '-']).bytes().next()?;
    if !first.is_ascii_digit() && first != b'.' {
        return None;
    }
    text.parse().ok().filter(|n: &f64| n.is_finite())
}

/// A number, or a percentage of `full`. `none` is a missing component.
fn component(text: &str, full: f64) -> Option<f64> {
    if text == "none" {
        return Some(f64::NAN);
    }
    match text.strip_suffix('%') {
        Some(percent) => Some(number(percent)? / 100. * full),
        None => number(text),
    }
}

/// An angle in degrees. A bare number is one already.
pub fn degrees(text: &str) -> Option<f64> {
    let units = [
        ("deg", 1.),
        ("grad", 0.9),
        ("rad", 180. / std::f64::consts::PI),
        ("turn", 360.),
    ];
    let unit = units.iter().find(|(unit, _)| text.ends_with(unit));
    let (unit, scale) = unit.unwrap_or(&("", 1.));
    Some(number(text.strip_suffix(unit)?)? * scale)
}

fn hex(digits: &str) -> Option<Color> {
    if !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let long = match digits.len() {
        3 | 4 => digits.chars().flat_map(|c| [c, c]).collect(),
        6 | 8 => digits.to_string(),
        _ => return None,
    };
    let value = u32::from_str_radix(&long, 16).ok()?;
    let rgba = if long.len() == 6 {
        value << 8 | 0xff
    } else {
        value
    };
    let [r, g, b, a] = rgba.to_be_bytes().map(|c| f64::from(c) / 255.);
    Some(Color::srgb(r, g, b, a))
}

/// `key` is trimmed and in lower case.
fn read(key: &str) -> Option<Color> {
    if key == "transparent" || key == "none" {
        return Some(TRANSPARENT);
    }
    if key == "black" {
        return Some(BLACK);
    }
    if let Some(digits) = key.strip_prefix('#') {
        return hex(digits);
    }
    if let Ok(index) = NAMED.binary_search_by_key(&key, |(name, _)| name) {
        let [_, r, g, b] = NAMED[index].1.to_be_bytes().map(|c| f64::from(c) / 255.);
        return Some(Color::srgb(r, g, b, 1.));
    }
    let (name, args) = key.strip_suffix(')')?.split_once('(')?;
    if name == "color-mix" {
        return color_mix(args);
    }

    let commas = split(args, |c| c == ',');
    let legacy = commas.len() > 1;
    let (mut parts, alpha) = if legacy {
        let alpha = commas.get(3).copied();
        (commas[..commas.len().min(3)].to_vec(), alpha)
    } else {
        let mut halves = split(args, |c| c == '/').into_iter();
        (words(halves.next()?), halves.next())
    };
    if commas.len() > 4 || args.matches('/').count() > usize::from(!legacy) {
        return None;
    }
    let space = if name == "color" {
        parse_space(parts.first()?).filter(|space| {
            use Space::{DisplayP3, Srgb, SrgbLinear, XyzD50, XyzD65};
            matches!(space, Srgb | SrgbLinear | DisplayP3 | XyzD50 | XyzD65)
        })
    } else {
        None
    };
    if name == "color" {
        parts.remove(0);
    }
    let [x, y, z] = parts[..] else { return None };
    let alpha = match alpha {
        Some(alpha) => component(alpha, 1.)?,
        None => 1.,
    };
    let angle = |text: &str| {
        if text == "none" {
            Some(f64::NAN)
        } else {
            degrees(text)
        }
    };
    // Percentages may also be written as plain numbers.
    let percent = |text: &str| Some((component(text, 100.)? / 100.).clamp(0., 1.));
    let (space, coords) = match name {
        "rgb" | "rgba" => {
            let channel = |text| Some((component(text, 255.)? / 255.).clamp(0., 1.));
            (Space::Srgb, [channel(x)?, channel(y)?, channel(z)?])
        }
        "hsl" | "hsla" => (Space::Hsl, [angle(x)?, percent(y)?, percent(z)?]),
        "hwb" if !legacy => (Space::Hwb, [angle(x)?, percent(y)?, percent(z)?]),
        "lab" if !legacy => (
            Space::Lab,
            [
                component(x, 100.)?.clamp(0., 100.),
                component(y, 125.)?,
                component(z, 125.)?,
            ],
        ),
        "lch" if !legacy => (
            Space::Lch,
            [
                component(x, 100.)?.clamp(0., 100.),
                component(y, 150.)?.max(0.),
                angle(z)?,
            ],
        ),
        "oklab" if !legacy => (
            Space::Oklab,
            [
                component(x, 1.)?.clamp(0., 1.),
                component(y, 0.4)?,
                component(z, 0.4)?,
            ],
        ),
        "oklch" if !legacy => (
            Space::Oklch,
            [
                component(x, 1.)?.clamp(0., 1.),
                component(y, 0.4)?.max(0.),
                angle(z)?,
            ],
        ),
        "color" if !legacy => (
            space?,
            [component(x, 1.)?, component(y, 1.)?, component(z, 1.)?],
        ),
        _ => return None,
    };
    Some(Color {
        space,
        coords,
        alpha: alpha.clamp(0., 1.),
        legacy: matches!(space, Space::Srgb | Space::Hsl | Space::Hwb) && name != "color",
    })
}

fn parse_space(name: &str) -> Option<Space> {
    Some(match name {
        "srgb" => Space::Srgb,
        "srgb-linear" => Space::SrgbLinear,
        "display-p3" => Space::DisplayP3,
        "hsl" => Space::Hsl,
        "hwb" => Space::Hwb,
        "lab" => Space::Lab,
        "lch" => Space::Lch,
        "oklab" => Space::Oklab,
        "oklch" => Space::Oklch,
        "xyz" | "xyz-d65" => Space::XyzD65,
        "xyz-d50" => Space::XyzD50,
        _ => return None,
    })
}

/// What follows `in`, such as `oklch longer hue`.
pub fn interpolation(text: &str) -> Option<(Space, Hue)> {
    let parts = words(text);
    let space = parse_space(parts.first()?)?;
    let hue = match parts[1..] {
        [] => Hue::Shorter,
        [way, "hue"] if matches!(space, Space::Hsl | Space::Hwb | Space::Lch | Space::Oklch) => {
            match way {
                "shorter" => Hue::Shorter,
                "longer" => Hue::Longer,
                "increasing" => Hue::Increasing,
                "decreasing" => Hue::Decreasing,
                _ => return None,
            }
        }
        _ => return None,
    };
    Some((space, hue))
}

/// `in <space>, <color> <percentage>?, <color> <percentage>?`
fn color_mix(args: &str) -> Option<Color> {
    let mut parts = split(args, |c| c == ',');
    let (space, hue) = match parts.first()?.strip_prefix("in ") {
        Some(method) => {
            parts.remove(0);
            interpolation(method)?
        }
        None => (Space::Oklab, Hue::Shorter),
    };
    let [first, second] = parts[..] else {
        return None;
    };
    let part = |text: &str| {
        let (mut color, mut share) = (None, None);
        for word in words(text) {
            match word.strip_suffix('%') {
                Some(percent) if share.is_none() => {
                    share = Some(number(percent).filter(|n| (0. ..=100.).contains(n))? / 100.);
                }
                _ if color.is_none() => color = Some(read(word)?),
                _ => return None,
            }
        }
        Some((color?, share))
    };
    let ((a, first), (b, second)) = (part(first)?, part(second)?);
    let (first, second) = match (first, second) {
        (Some(first), Some(second)) => (first, second),
        (Some(first), None) => (first, 1. - first),
        (None, Some(second)) => (1. - second, second),
        (None, None) => (0.5, 0.5),
    };
    let total = first + second;
    if total <= 0. {
        return None;
    }
    let mut out = a.mix(b, second / total, space, hue);
    // Shares that add up to less than everything leave the rest transparent.
    out.alpha *= total.min(1.);
    Some(out)
}

/// Whether a fill is a colour rather than a gradient.
pub fn is_color(value: &str) -> bool {
    !value.contains("gradient(")
}

pub fn parse(value: &str) -> Result<Color4f> {
    Color::parse(value).map(Color::resolve)
}

/// Sorted for binary search. Mirrors `src/css/colors.ts`.
const NAMED: &[(&str, u32)] = &[
    ("aliceblue", 0xf0f8ff),
    ("antiquewhite", 0xfaebd7),
    ("aqua", 0x00ffff),
    ("aquamarine", 0x7fffd4),
    ("azure", 0xf0ffff),
    ("beige", 0xf5f5dc),
    ("bisque", 0xffe4c4),
    ("black", 0x000000),
    ("blanchedalmond", 0xffebcd),
    ("blue", 0x0000ff),
    ("blueviolet", 0x8a2be2),
    ("brown", 0xa52a2a),
    ("burlywood", 0xdeb887),
    ("cadetblue", 0x5f9ea0),
    ("chartreuse", 0x7fff00),
    ("chocolate", 0xd2691e),
    ("coral", 0xff7f50),
    ("cornflowerblue", 0x6495ed),
    ("cornsilk", 0xfff8dc),
    ("crimson", 0xdc143c),
    ("cyan", 0x00ffff),
    ("darkblue", 0x00008b),
    ("darkcyan", 0x008b8b),
    ("darkgoldenrod", 0xb8860b),
    ("darkgray", 0xa9a9a9),
    ("darkgreen", 0x006400),
    ("darkgrey", 0xa9a9a9),
    ("darkkhaki", 0xbdb76b),
    ("darkmagenta", 0x8b008b),
    ("darkolivegreen", 0x556b2f),
    ("darkorange", 0xff8c00),
    ("darkorchid", 0x9932cc),
    ("darkred", 0x8b0000),
    ("darksalmon", 0xe9967a),
    ("darkseagreen", 0x8fbc8f),
    ("darkslateblue", 0x483d8b),
    ("darkslategray", 0x2f4f4f),
    ("darkslategrey", 0x2f4f4f),
    ("darkturquoise", 0x00ced1),
    ("darkviolet", 0x9400d3),
    ("deeppink", 0xff1493),
    ("deepskyblue", 0x00bfff),
    ("dimgray", 0x696969),
    ("dimgrey", 0x696969),
    ("dodgerblue", 0x1e90ff),
    ("firebrick", 0xb22222),
    ("floralwhite", 0xfffaf0),
    ("forestgreen", 0x228b22),
    ("fuchsia", 0xff00ff),
    ("gainsboro", 0xdcdcdc),
    ("ghostwhite", 0xf8f8ff),
    ("gold", 0xffd700),
    ("goldenrod", 0xdaa520),
    ("gray", 0x808080),
    ("green", 0x008000),
    ("greenyellow", 0xadff2f),
    ("grey", 0x808080),
    ("honeydew", 0xf0fff0),
    ("hotpink", 0xff69b4),
    ("indianred", 0xcd5c5c),
    ("indigo", 0x4b0082),
    ("ivory", 0xfffff0),
    ("khaki", 0xf0e68c),
    ("lavender", 0xe6e6fa),
    ("lavenderblush", 0xfff0f5),
    ("lawngreen", 0x7cfc00),
    ("lemonchiffon", 0xfffacd),
    ("lightblue", 0xadd8e6),
    ("lightcoral", 0xf08080),
    ("lightcyan", 0xe0ffff),
    ("lightgoldenrodyellow", 0xfafad2),
    ("lightgray", 0xd3d3d3),
    ("lightgreen", 0x90ee90),
    ("lightgrey", 0xd3d3d3),
    ("lightpink", 0xffb6c1),
    ("lightsalmon", 0xffa07a),
    ("lightseagreen", 0x20b2aa),
    ("lightskyblue", 0x87cefa),
    ("lightslategray", 0x778899),
    ("lightslategrey", 0x778899),
    ("lightsteelblue", 0xb0c4de),
    ("lightyellow", 0xffffe0),
    ("lime", 0x00ff00),
    ("limegreen", 0x32cd32),
    ("linen", 0xfaf0e6),
    ("magenta", 0xff00ff),
    ("maroon", 0x800000),
    ("mediumaquamarine", 0x66cdaa),
    ("mediumblue", 0x0000cd),
    ("mediumorchid", 0xba55d3),
    ("mediumpurple", 0x9370db),
    ("mediumseagreen", 0x3cb371),
    ("mediumslateblue", 0x7b68ee),
    ("mediumspringgreen", 0x00fa9a),
    ("mediumturquoise", 0x48d1cc),
    ("mediumvioletred", 0xc71585),
    ("midnightblue", 0x191970),
    ("mintcream", 0xf5fffa),
    ("mistyrose", 0xffe4e1),
    ("moccasin", 0xffe4b5),
    ("navajowhite", 0xffdead),
    ("navy", 0x000080),
    ("oldlace", 0xfdf5e6),
    ("olive", 0x808000),
    ("olivedrab", 0x6b8e23),
    ("orange", 0xffa500),
    ("orangered", 0xff4500),
    ("orchid", 0xda70d6),
    ("palegoldenrod", 0xeee8aa),
    ("palegreen", 0x98fb98),
    ("paleturquoise", 0xafeeee),
    ("palevioletred", 0xdb7093),
    ("papayawhip", 0xffefd5),
    ("peachpuff", 0xffdab9),
    ("peru", 0xcd853f),
    ("pink", 0xffc0cb),
    ("plum", 0xdda0dd),
    ("powderblue", 0xb0e0e6),
    ("purple", 0x800080),
    ("rebeccapurple", 0x663399),
    ("red", 0xff0000),
    ("rosybrown", 0xbc8f8f),
    ("royalblue", 0x4169e1),
    ("saddlebrown", 0x8b4513),
    ("salmon", 0xfa8072),
    ("sandybrown", 0xf4a460),
    ("seagreen", 0x2e8b57),
    ("seashell", 0xfff5ee),
    ("sienna", 0xa0522d),
    ("silver", 0xc0c0c0),
    ("skyblue", 0x87ceeb),
    ("slateblue", 0x6a5acd),
    ("slategray", 0x708090),
    ("slategrey", 0x708090),
    ("snow", 0xfffafa),
    ("springgreen", 0x00ff7f),
    ("steelblue", 0x4682b4),
    ("tan", 0xd2b48c),
    ("teal", 0x008080),
    ("thistle", 0xd8bfd8),
    ("tomato", 0xff6347),
    ("turquoise", 0x40e0d0),
    ("violet", 0xee82ee),
    ("wheat", 0xf5deb3),
    ("white", 0xffffff),
    ("whitesmoke", 0xf5f5f5),
    ("yellow", 0xffff00),
    ("yellowgreen", 0x9acd32),
];

#[cfg(test)]
mod tests {
    use super::*;

    fn rgba(value: &str) -> [f32; 4] {
        let c = parse(value).unwrap();
        [c.r, c.g, c.b, c.a]
    }

    /// As 8-bit channels, the way browsers report a colour.
    fn bytes(value: &str) -> [u8; 4] {
        rgba(value).map(|v| (v * 255.).round() as u8)
    }

    #[test]
    fn accepts_every_css_form() {
        for form in [
            "#f00",
            "#ff0000",
            "#FF0000ff",
            "red",
            " RED ",
            "rgb(255, 0, 0)",
            "rgb(255,0,0,1)",
            "rgb(100%, 0%, 0%)",
            "rgb(255 0 0)",
            "rgb(100% 0% 0% / 100%)",
            "hsl(0, 100%, 50%)",
            "hsl(360, 100%, 50%)",
            "hsl(1turn 100% 50%)",
            "hsl(0 100 50 / 1)",
            "hwb(0 0% 0%)",
            "lab(54.29% 80.8 69.89)",
            "lch(54.29% 106.84 40.86)",
            "oklab(62.8% 0.22486 0.12585)",
            "oklch(62.8% 0.25768 29.23)",
            "oklch(0.628 0.25768 29.23deg)",
            "color(srgb 1 0 0)",
            "color(srgb-linear 100% 0 0)",
            "color-mix(in srgb, red, red)",
        ] {
            assert_eq!(bytes(form), [255, 0, 0, 255], "{form}");
        }
        assert_eq!(rgba("rgba(255,0,0,50%)")[3], 0.5);
        assert_eq!(rgba("rgb(255 0 0 / .5)")[3], 0.5);
        assert_eq!(rgba("#f008")[3], 136. / 255.);
        assert_eq!(rgba("transparent"), [0.; 4]);
    }

    #[test]
    fn converts_between_spaces() {
        for (value, expected) in [
            ("hwb(120 20% 40%)", [51, 153, 51, 255]),
            ("hwb(0 60% 60%)", [128, 128, 128, 255]),
            ("lab(50% 0 0)", [119, 119, 119, 255]),
            ("lch(50% 0 none)", [119, 119, 119, 255]),
            ("oklab(50% 0 0)", [99, 99, 99, 255]),
            ("oklch(70% 0.1 200)", [64, 177, 183, 255]),
            ("color(xyz 0.9505 1 1.089)", [255, 255, 255, 255]),
        ] {
            let near = bytes(value)
                .iter()
                .zip(expected)
                .all(|(a, b)| a.abs_diff(b) <= 1);
            assert!(near, "{value}: {:?}", bytes(value));
        }
    }

    #[test]
    fn round_trips_through_every_space() {
        use Space::*;
        let color = Color::srgb(0.2, 0.5, 0.8, 1.);
        for space in [
            Srgb, SrgbLinear, DisplayP3, Hsl, Hwb, Lab, Lch, Oklab, Oklch, XyzD50, XyzD65,
        ] {
            let back = color.to(space).to(Srgb).coords;
            for (a, b) in back.iter().zip(color.coords) {
                assert!((a - b).abs() < 1e-4, "{space:?}: {back:?}");
            }
        }
    }

    #[test]
    fn colors_outside_srgb_lose_chroma_instead_of_hue() {
        // The greenest Display P3 has: clipping would leave it at 0, 255, 0.
        let [r, g, b, _] = bytes("color(display-p3 0 1 0)");
        assert!(r < 40 && g > 240 && b < 90, "{r} {g} {b}");
        assert_eq!(bytes("oklch(100% 0.4 30)"), [255; 4]);
        assert_eq!(bytes("oklch(0% 0.4 30)"), [0, 0, 0, 255]);
        let hue = |c: &str| Color::parse(c).unwrap().to(Space::Oklch).coords[2];
        let mapped = parse("oklch(70% 0.4 150)").unwrap();
        let mapped = Color::srgb(mapped.r.into(), mapped.g.into(), mapped.b.into(), 1.);
        let difference = mapped.to(Space::Oklch).coords[2] - hue("oklch(70% 0.4 150)");
        assert!(difference.abs() < 6., "{difference}");
    }

    #[test]
    fn mixes() {
        assert_eq!(bytes("color-mix(in srgb, red, blue)"), [128, 0, 128, 255]);
        assert_eq!(
            bytes("color-mix(in srgb, red 25%, blue)"),
            [64, 0, 191, 255]
        );
        assert_eq!(
            bytes("color-mix(in srgb, blue, red 25%)"),
            [64, 0, 191, 255]
        );
        // Transparent has no colour to add.
        assert_eq!(
            bytes("color-mix(in srgb, red, transparent)"),
            [255, 0, 0, 128]
        );
        assert_eq!(rgba("color-mix(in srgb, red 20%, blue 20%)")[3], 0.4);
        // Halfway from red to blue is purple one way round and green the other.
        assert_eq!(bytes("color-mix(in hsl, red, blue)"), [255, 0, 255, 255]);
        assert_eq!(
            bytes("color-mix(in hsl longer hue, red, blue)"),
            [0, 255, 0, 255]
        );
        // White has no hue, so it takes the other colour's.
        let [r, g, b, _] = bytes("color-mix(in oklch, white, blue)");
        assert!(b > r && b > g, "{r} {g} {b}");
        assert_eq!(
            bytes("color-mix(in srgb, rgb(255 0 0), color-mix(in srgb, blue, blue))"),
            [128, 0, 128, 255]
        );
    }

    #[test]
    fn rejects_what_is_not_a_color() {
        for bad in [
            "",
            "nope",
            "rgb(",
            "rgb()",
            "rgb(1)",
            "rgb(1, 2)",
            "rgb(1 2 3 4)",
            "rgb(1, 2, 3, 4, 5)",
            "rgb(1, 2, 3 / 4)",
            "rgb(a b c)",
            "rgb(1px 2 3)",
            "rgb(inf nan 1)",
            "oklch(1, 2, 3)",
            "oklch(50% 0.1 20px)",
            "color(oklab 1 0 0)",
            "color()",
            "color-mix(in nope, red, blue)",
            "color-mix(in srgb longer hue, red, blue)",
            "color-mix(in srgb, red)",
            "color-mix(in srgb, red 0%, blue 0%)",
            "#12",
            "#12345",
            "#gggggg",
            "#+12",
            ")(",
            "#\u{1794}\u{1794}",
            "var(--red)",
        ] {
            let error = parse(bad).unwrap_err();
            assert_eq!(error, format!("Invalid color {bad:?}."));
        }
    }

    #[test]
    fn names_are_sorted() {
        assert!(NAMED.windows(2).all(|w| w[0].0 < w[1].0));
    }

    #[test]
    fn parses_numbers_like_javascript() {
        assert_eq!(parse_float("12.5px"), Some(12.5));
        assert_eq!(parse_float("-.5"), Some(-0.5));
        assert_eq!(parse_float("1e2x"), Some(100.));
        assert_eq!(parse_float("3e"), Some(3.));
        assert_eq!(parse_float("px"), None);
        assert_eq!(parse_float("."), None);
    }
}
