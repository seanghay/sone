//! CSS lengths, `calc()` and positions.
use taffy::CalcHandle;

use super::color::words;
use crate::error::Result;

/// Pixels plus a share of something: the parent's width, a gradient's line.
/// Every `calc()` of lengths and percentages comes down to this.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Length {
    pub px: f32,
    /// 1 is 100%.
    pub percent: f32,
}

/// In pixels, 96 to the inch. `em` and `rem` depend on the text around them, so
/// `src/css/units.ts` has replaced those already.
const UNITS: [(&str, f64); 7] = [
    ("px", 1.),
    ("mm", 96. / 25.4),
    ("cm", 96. / 2.54),
    ("in", 96.),
    ("pt", 96. / 72.),
    ("pc", 16.),
    ("q", 96. / 101.6),
];

#[derive(Clone, Copy)]
enum Term {
    Number(f64),
    Length { px: f64, percent: f64 },
}

impl Term {
    fn times(self, other: Self) -> Option<Self> {
        match (self, other) {
            (Self::Number(a), Self::Number(b)) => Some(Self::Number(a * b)),
            (Self::Length { px, percent }, Self::Number(n))
            | (Self::Number(n), Self::Length { px, percent }) => Some(Self::Length {
                px: px * n,
                percent: percent * n,
            }),
            _ => None,
        }
    }

    fn plus(self, other: Self, sign: f64) -> Option<Self> {
        match (self, other) {
            (Self::Number(a), Self::Number(b)) => Some(Self::Number(a + sign * b)),
            (
                Self::Length { px, percent },
                Self::Length {
                    px: px2,
                    percent: percent2,
                },
            ) => Some(Self::Length {
                px: px + sign * px2,
                percent: percent + sign * percent2,
            }),
            _ => None,
        }
    }
}

/// Reads the sums inside `calc()`.
struct Calc<'a>(&'a str);

impl Calc<'_> {
    fn sum(&mut self, depth: u32) -> Option<Term> {
        let mut out = self.product(depth)?;
        loop {
            // CSS wants spaces around + and -, as `1px -2px` is two values.
            let rest = self.0.trim_start();
            let sign = match rest.as_bytes().first() {
                Some(b'+') => 1.,
                Some(b'-') => -1.,
                _ => return Some(out),
            };
            if rest.len() == self.0.len() || !rest[1..].starts_with(char::is_whitespace) {
                return None;
            }
            self.0 = &rest[1..];
            out = out.plus(self.product(depth)?, sign)?;
        }
    }

    fn product(&mut self, depth: u32) -> Option<Term> {
        let mut out = self.value(depth)?;
        loop {
            let rest = self.0.trim_start();
            let divides = match rest.as_bytes().first() {
                Some(b'*') => false,
                Some(b'/') => true,
                _ => return Some(out),
            };
            self.0 = &rest[1..];
            let mut by = self.value(depth)?;
            if divides {
                by = match by {
                    Term::Number(n) if n != 0. => Term::Number(1. / n),
                    _ => return None,
                };
            }
            out = out.times(by)?;
        }
    }

    fn value(&mut self, depth: u32) -> Option<Term> {
        self.0 = self.0.trim_start();
        let inner = self.0.strip_prefix("calc").unwrap_or(self.0);
        if let Some(inner) = inner.strip_prefix('(') {
            // Deep nesting is no use to anyone, and would overflow the stack.
            if depth > 32 {
                return None;
            }
            self.0 = inner;
            let out = self.sum(depth + 1)?;
            self.0 = self.0.trim_start().strip_prefix(')')?;
            return Some(out);
        }
        let signed = usize::from(self.0.starts_with(['+', '-']));
        let end = self.0[signed..]
            .find(|c: char| !c.is_ascii_alphanumeric() && c != '.' && c != '%')
            .map_or(self.0.len(), |at| at + signed);
        let (word, rest) = self.0.split_at(end);
        self.0 = rest;
        term(word)
    }
}

/// A number with or without a unit.
fn term(word: &str) -> Option<Term> {
    let end = word
        .find(|c: char| !c.is_ascii_digit() && !matches!(c, '.' | '+' | '-'))
        .unwrap_or(word.len());
    // An exponent, as JavaScript writes very small numbers: `1e-7px`.
    let end = match word[end..].strip_prefix('e') {
        Some(rest) => {
            let signed = usize::from(rest.starts_with(['+', '-']));
            let digits = rest[signed..].bytes().take_while(u8::is_ascii_digit);
            match digits.count() {
                0 => end,
                count => end + 1 + signed + count,
            }
        }
        None => end,
    };
    let (number, unit) = word.split_at(end);
    let number: f64 = number.parse().ok().filter(|n: &f64| n.is_finite())?;
    if unit.is_empty() {
        return Some(Term::Number(number));
    }
    if unit == "%" {
        return Some(Term::Length {
            px: 0.,
            percent: number / 100.,
        });
    }
    let (_, scale) = UNITS.iter().find(|(name, _)| *name == unit)?;
    Some(Term::Length {
        px: number * scale,
        percent: 0.,
    })
}

impl Length {
    pub const fn px(px: f32) -> Self {
        Self { px, percent: 0. }
    }

    pub const fn percent(percent: f32) -> Self {
        Self { px: 0., percent }
    }

    pub fn at(self, basis: f32) -> f32 {
        if self.percent == 0. {
            // `basis` can be infinite.
            self.px
        } else {
            self.px + self.percent * basis
        }
    }

    /// `12`, `12px`, `4mm`, `50%` or `calc(100% - 4mm)`.
    pub fn read(text: &str) -> Option<Self> {
        let key = text.trim().to_ascii_lowercase();
        let term = if key.starts_with("calc(") {
            let mut calc = Calc(&key);
            let term = calc.value(0)?;
            if !calc.0.trim().is_empty() {
                return None;
            }
            term
        } else {
            term(&key)?
        };
        Some(match term {
            Term::Number(px) => Self::px(px as f32),
            Term::Length { px, percent } => Self {
                px: px as f32,
                percent: percent as f32,
            },
        })
    }

    pub fn parse(text: &str) -> Result<Self> {
        Self::read(text).ok_or_else(|| format!("Invalid length {text:?}."))
    }

    /// Both numbers in one integer, for Taffy to hand back to [`resolve`]. Its
    /// low three bits must be zero, which costs the percentage a digit no one
    /// will miss.
    pub fn handle(self) -> CalcHandle {
        let bits = u64::from(self.px.to_bits()) << 32 | u64::from(self.percent.to_bits() & !7);
        CalcHandle::from_bits(bits)
    }
}

/// What a `calc()` that Taffy holds comes to.
pub fn resolve(handle: CalcHandle, basis: f32) -> f32 {
    let bits = handle.to_bits();
    Length {
        px: f32::from_bits((bits >> 32) as u32),
        percent: f32::from_bits(bits as u32),
    }
    .at(basis)
}

/// A point in a box, such as `center`, `10px 20%` or `right 10px bottom 0`.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Position {
    pub x: Length,
    pub y: Length,
}

impl Position {
    pub const CENTER: Self = Self {
        x: Length::percent(0.5),
        y: Length::percent(0.5),
    };

    pub fn read(text: &str) -> Option<Self> {
        let key = text.trim().to_ascii_lowercase();
        let words = words(&key);
        let side = |word: &str| {
            Some(match word {
                "left" | "top" => 0.,
                "center" => 0.5,
                "right" | "bottom" => 1.,
                _ => return None,
            })
        };
        let vertical = |word: &str| matches!(word, "top" | "bottom");
        let horizontal = |word: &str| matches!(word, "left" | "right");
        let one = |word: &str| {
            side(word)
                .map(Length::percent)
                .or_else(|| Length::read(word))
        };
        match words[..] {
            [only] if vertical(only) => Some(Self {
                y: one(only)?,
                ..Self::CENTER
            }),
            [only] => Some(Self {
                x: one(only)?,
                ..Self::CENTER
            }),
            [first, second] => {
                let (x, y) = if vertical(first) || horizontal(second) {
                    (second, first)
                } else {
                    (first, second)
                };
                if vertical(x) || horizontal(y) {
                    return None;
                }
                Some(Self {
                    x: one(x)?,
                    y: one(y)?,
                })
            }
            [_, _, _] | [_, _, _, _] => {
                // Each side may be followed by a distance from it.
                let (mut x, mut y, mut centers) = (None, None, 0);
                let mut rest = &words[..];
                while let [name, tail @ ..] = rest {
                    let base = side(name)?;
                    let offset = tail.first().and_then(|word| Length::read(word));
                    rest = &tail[usize::from(offset.is_some())..];
                    if *name == "center" {
                        if offset.is_some() {
                            return None;
                        }
                        centers += 1;
                        continue;
                    }
                    let offset = offset.unwrap_or_default();
                    let sign = if base == 1. { -1. } else { 1. };
                    let slot = if vertical(name) { &mut y } else { &mut x };
                    if slot.is_some() {
                        return None;
                    }
                    *slot = Some(Length {
                        px: sign * offset.px,
                        percent: base + sign * offset.percent,
                    });
                }
                let missing = usize::from(x.is_none()) + usize::from(y.is_none());
                if missing != centers {
                    return None;
                }
                let middle = Length::percent(0.5);
                Some(Self {
                    x: x.unwrap_or(middle),
                    y: y.unwrap_or(middle),
                })
            }
            _ => None,
        }
    }

    pub fn parse(text: &str) -> Result<Self> {
        Self::read(text).ok_or_else(|| format!("Invalid position {text:?}."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> (f32, f32) {
        let Length { px, percent } = Length::parse(text).unwrap();
        (px, percent)
    }

    #[test]
    fn reads_every_unit() {
        assert_eq!(read("12"), (12., 0.));
        assert_eq!(read(" 12PX "), (12., 0.));
        assert_eq!(read("-1.5px"), (-1.5, 0.));
        assert_eq!(read(".5in"), (48., 0.));
        assert_eq!(read("2.54cm"), (96., 0.));
        assert_eq!(read("25.4mm"), (96., 0.));
        assert_eq!(read("72pt"), (96., 0.));
        assert_eq!(read("6pc"), (96., 0.));
        assert_eq!(read("101.6Q"), (96., 0.));
        assert_eq!(read("50%"), (0., 0.5));
        assert_eq!(read("1e-3px"), (0.001, 0.));
        assert_eq!(read("1e2px"), (100., 0.));
    }

    #[test]
    fn works_out_calc() {
        assert_eq!(read("calc(100% - 20px)"), (-20., 1.));
        assert_eq!(read("calc(1in + 4px * 2)"), (104., 0.));
        assert_eq!(read("calc((100% - 30px) / 3)"), (-10., 1. / 3.));
        assert_eq!(read("calc(2 * (10px + 5%))"), (20., 0.1));
        assert_eq!(read("calc(calc(1px + 1px) * -3)"), (-6., 0.));
        assert_eq!(read("CALC( 50% )"), (0., 0.5));
    }

    #[test]
    fn rejects_what_is_not_a_length() {
        for bad in [
            "",
            "px",
            "12 px",
            "12xx",
            "1px 2px",
            "1.2.3px",
            "NaN",
            "infpx",
            "calc()",
            "calc(1px",
            "calc(1px) 2px",
            "calc(1px+2px)",
            "calc(1px + 2)",
            "calc(1px * 2px)",
            "calc(1px / 0)",
            "calc(1px / 2px)",
            "2em",
        ] {
            assert!(Length::parse(bad).is_err(), "{bad}");
        }
        assert!(Length::parse(&format!("calc{}1px", "(".repeat(5000))).is_err());
    }

    #[test]
    fn survives_the_trip_through_taffy() {
        for (px, percent) in [(-20., 1.), (0.1, -0.5), (0., 1. / 3.), (1e6, 0.07)] {
            let length = Length { px, percent };
            let out = resolve(length.handle(), 600.);
            assert!((out - length.at(600.)).abs() <= 0.001, "{out}");
        }
        assert_eq!(Length::px(5.).at(f32::INFINITY), 5.);
    }

    #[test]
    fn reads_positions() {
        let read = |text: &str| {
            let Position { x, y } = Position::parse(text).unwrap();
            ((x.px, x.percent), (y.px, y.percent))
        };
        assert_eq!(read("center"), ((0., 0.5), (0., 0.5)));
        assert_eq!(read("left"), ((0., 0.), (0., 0.5)));
        assert_eq!(read("bottom"), ((0., 0.5), (0., 1.)));
        assert_eq!(read("top right"), ((0., 1.), (0., 0.)));
        assert_eq!(read("right top"), ((0., 1.), (0., 0.)));
        assert_eq!(read("10px 20%"), ((10., 0.), (0., 0.2)));
        assert_eq!(read("center 5px"), ((0., 0.5), (5., 0.)));
        assert_eq!(read("right 10px bottom 20%"), ((-10., 1.), (0., 0.8)));
        assert_eq!(read("bottom 4px center"), ((0., 0.5), (-4., 1.)));
        assert_eq!(read("calc(50% + 3px) 0"), ((3., 0.5), (0., 0.)));
        for bad in [
            "",
            "top bottom",
            "left right",
            "1px 2px 3px",
            "up",
            "left top 1px 2px 3px",
        ] {
            assert!(Position::parse(bad).is_err(), "{bad}");
        }
    }
}
