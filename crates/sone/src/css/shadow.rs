//! CSS `box-shadow` and `text-shadow`.
use serde_json::Value;
use skia_safe::Color4f;

use super::{
    color::{self, split, words},
    length::Length,
};
use crate::{doc::number, error::Result};

#[derive(Clone, Debug, PartialEq)]
pub struct Shadow {
    pub inset: bool,
    pub offset: (f32, f32),
    pub blur: f32,
    pub spread: f32,
    /// `None` is the colour of whatever casts it.
    pub color: Option<Color4f>,
}

impl Shadow {
    fn one(text: &str) -> Result<Self> {
        let fail = |why: &str| Err(format!("Invalid shadow {text:?}: {why}."));
        let (mut inset, mut color, mut lengths) = (false, None, Vec::new());
        for word in words(text) {
            if word.eq_ignore_ascii_case("inset") {
                inset = true;
            } else if let Some(length) = Length::read(word) {
                if length.percent != 0. {
                    return fail("percentages have no meaning here");
                }
                lengths.push(length.px);
            } else if color.is_none() {
                color = Some(color::parse(word)?);
            } else {
                return fail("it has more than one color");
            }
        }
        let [x, y, ref rest @ ..] = lengths[..] else {
            return fail("it needs an x and a y offset");
        };
        let blur = rest.first().copied().unwrap_or(0.);
        if rest.len() > 2 {
            return fail("it has more than four lengths");
        }
        if blur < 0. {
            return fail("the blur cannot be negative");
        }
        Ok(Self {
            inset,
            offset: (x, y),
            blur,
            spread: rest.get(1).copied().unwrap_or(0.),
            color,
        })
    }

    /// CSS text, or an object with the same parts.
    pub fn parse(value: &Value) -> Result<Vec<Self>> {
        if let Some(text) = value.as_str() {
            if text.trim().eq_ignore_ascii_case("none") {
                return Ok(Vec::new());
            }
            return split(text, |c| c == ',')
                .into_iter()
                .map(Self::one)
                .collect();
        }
        if !value.is_object() {
            return Err(format!("Invalid shadow {value}."));
        }
        let part = |key| value.get(key).and_then(number).unwrap_or(0.);
        let color = value.get("color").and_then(Value::as_str);
        Ok(vec![Self {
            inset: value.get("inset").and_then(Value::as_bool).unwrap_or(false),
            offset: (part("offsetX"), part("offsetY")),
            blur: part("blurRadius").max(0.),
            spread: part("spreadRadius"),
            color: color.map(color::parse).transpose()?,
        }])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> Result<Vec<Shadow>> {
        Shadow::parse(&text.into())
    }

    fn shadow(offset: (f32, f32), blur: f32, spread: f32) -> Shadow {
        Shadow {
            inset: false,
            offset,
            blur,
            spread,
            color: None,
        }
    }

    #[test]
    fn reads_every_part_in_any_order() {
        let red = Some(Color4f::new(1., 0., 0., 1.));
        assert_eq!(parse("1px 2px").unwrap(), [shadow((1., 2.), 0., 0.)]);
        assert_eq!(
            parse("-1.5px .5px 4px -2px").unwrap(),
            [shadow((-1.5, 0.5), 4., -2.)]
        );
        for text in ["red 0 1px 2px inset", "inset 0 1px 2px red"] {
            let expected = Shadow {
                inset: true,
                color: red,
                ..shadow((0., 1.), 2., 0.)
            };
            assert_eq!(parse(text).unwrap(), [expected], "{text}");
        }
        assert_eq!(parse("none").unwrap(), []);
    }

    #[test]
    fn reads_colors_with_spaces_and_commas() {
        let list = parse("0 1px rgb(0 0 0 / 50%), 1mm 0 rgba(255, 0, 0, 0.5)").unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].color, Some(Color4f::new(0., 0., 0., 0.5)));
        assert_eq!(list[1].color, Some(Color4f::new(1., 0., 0., 0.5)));
        assert!((list[1].offset.0 - 3.7795).abs() < 1e-3);
    }

    #[test]
    fn says_what_is_wrong() {
        for (text, message) in [
            ("1px", "x and a y offset"),
            ("", "x and a y offset"),
            ("1px 2px 3px 4px 5px", "more than four"),
            ("1px 2px -3px", "negative"),
            ("1px 2px red blue", "more than one color"),
            ("1px 2px reed", "Invalid color \"reed\""),
            ("10% 2px", "percentages"),
        ] {
            let error = parse(text).unwrap_err();
            assert!(error.contains(message), "{text}: {error}");
        }
    }
}
