//! CSS filter functions as Skia image filters and SVG elements.
use skia_safe::{color_filters, image_filters, Color4f, ImageFilter, Matrix, TileMode, Vector};

use crate::{
    css::{
        color::{self, words},
        length::Length,
        shadow::Shadow,
    },
    error::Result,
    paint::svg,
};

enum Step {
    /// A sigma.
    Blur(f32),
    Shadow(Shadow),
    Colors([f32; 20]),
}

impl Step {
    fn filter(&self) -> Option<ImageFilter> {
        match self {
            Self::Blur(sigma) => image_filters::blur((*sigma, *sigma), TileMode::Decal, None, None),
            Self::Shadow(shadow) => {
                let sigma = shadow.blur / 2.;
                image_filters::drop_shadow(
                    shadow.offset,
                    (sigma, sigma),
                    shadow.color.unwrap_or(Color4f::new(0., 0., 0., 1.)),
                    None,
                    None,
                    None,
                )
            }
            Self::Colors(matrix) => {
                let filter = color_filters::matrix_row_major(matrix, None);
                image_filters::color_filter(filter, None, None)
            }
        }
    }

    /// SVG applies filters after the transforms in `matrix`.
    fn element(&self, matrix: &Matrix) -> String {
        match self {
            Self::Blur(sigma) => svg::blur(*sigma, matrix),
            Self::Shadow(shadow) => {
                let Vector { x, y } = matrix.map_vector(shadow.offset);
                let blur = svg::blur(shadow.blur / 2., matrix);
                let Color4f { r, g, b, a } = shadow.color.unwrap_or(Color4f::new(0., 0., 0., 1.));
                let [r, g, b] = [r, g, b].map(|v| v * 255.);
                format!(
                    "{}<feOffset dx=\"{x}\" dy=\"{y}\" result=\"blur\"/>\
                     <feFlood flood-color=\"rgb({r:.0},{g:.0},{b:.0})\" flood-opacity=\"{a}\"/>\
                     <feComposite operator=\"in\" in2=\"blur\"/>\
                     <feMerge><feMergeNode/><feMergeNode in=\"source\"/></feMerge>",
                    blur.replace("<feGaussianBlur", "<feGaussianBlur in=\"source\"")
                )
            }
            Self::Colors(values) => {
                let values: Vec<_> = values.iter().map(f32::to_string).collect();
                format!(
                    "<feColorMatrix type=\"matrix\" values=\"{}\"/>",
                    values.join(" ")
                )
            }
        }
    }
}

/// `0.5` or `50%`. Nothing at all is the whole effect, as in CSS.
fn amount(value: &str) -> Option<f32> {
    let value = value.trim();
    if value.is_empty() {
        return Some(1.);
    }
    let Length { px, percent } = Length::read(value)?;
    let number = value.ends_with('%') || value.parse::<f32>().is_ok();
    number.then_some(px + percent)
}

/// A matrix from its colour part; alpha is left alone.
fn colors(rows: [[f32; 3]; 3], offset: f32) -> [f32; 20] {
    let [r, g, b] = rows;
    [
        r[0], r[1], r[2], 0., offset, //
        g[0], g[1], g[2], 0., offset, //
        b[0], b[1], b[2], 0., offset, //
        0., 0., 0., 1., 0.,
    ]
}

fn scale(amount: f32, offset: f32) -> [f32; 20] {
    colors(
        [[amount, 0., 0.], [0., amount, 0.], [0., 0., amount]],
        offset,
    )
}

/// Mix from the identity (0) towards `target` (1).
fn mix(target: [[f32; 3]; 3], amount: f32) -> [f32; 20] {
    let mut rows = target;
    for (i, row) in rows.iter_mut().enumerate() {
        for (j, value) in row.iter_mut().enumerate() {
            let identity = if i == j { 1. } else { 0. };
            *value = identity + (*value - identity) * amount;
        }
    }
    colors(rows, 0.)
}

const GRAY: [f32; 3] = [0.213, 0.715, 0.072];
const SEPIA: [[f32; 3]; 3] = [
    [0.393, 0.769, 0.189],
    [0.349, 0.686, 0.168],
    [0.272, 0.534, 0.131],
];

fn hue_rotate(degrees: f32) -> [f32; 20] {
    let (s, c) = degrees.to_radians().sin_cos();
    colors(
        [
            [
                0.213 + c * 0.787 - s * 0.213,
                0.715 - c * 0.715 - s * 0.715,
                0.072 - c * 0.072 + s * 0.928,
            ],
            [
                0.213 - c * 0.213 + s * 0.143,
                0.715 + c * 0.285 + s * 0.14,
                0.072 - c * 0.072 - s * 0.283,
            ],
            [
                0.213 - c * 0.213 - s * 0.787,
                0.715 - c * 0.715 + s * 0.715,
                0.072 + c * 0.928 + s * 0.072,
            ],
        ],
        0.,
    )
}

/// `Ok(None)` for no effect.
fn function(name: &str, args: &str) -> Result<Option<Step>> {
    let invalid = || format!("Invalid filter \"{name}({args})\".");
    let matrix = match name {
        "blur" => {
            // The value is the sigma, where a shadow's blur is twice that.
            let sigma = match args.trim() {
                "" => 0.,
                args => {
                    Length::read(args)
                        .filter(|l| l.percent == 0. && l.px >= 0.)
                        .ok_or_else(invalid)?
                        .px
                }
            };
            return Ok((sigma > 0.).then_some(Step::Blur(sigma)));
        }
        "drop-shadow" => {
            let mut shadows = Shadow::parse(&args.into())?;
            return match shadows.pop() {
                Some(shadow) if shadows.is_empty() && !shadow.inset && shadow.spread == 0. => {
                    Ok(Some(Step::Shadow(shadow)))
                }
                _ => Err(invalid()),
            };
        }
        "hue-rotate" => {
            let degrees = match args.trim() {
                "" => 0.,
                args => color::degrees(args).ok_or_else(invalid)?,
            };
            hue_rotate(degrees as f32)
        }
        _ => {
            let value = amount(args).filter(|v| *v >= 0.).ok_or_else(invalid)?;
            match name {
                "brightness" => scale(value, 0.),
                "contrast" => scale(value, 0.5 * (1. - value)),
                "invert" => scale(1. - 2. * value.min(1.), value.min(1.)),
                "saturate" => mix([GRAY; 3], 1. - value),
                "grayscale" => mix([GRAY; 3], value.min(1.)),
                "sepia" => mix(SEPIA, value.min(1.)),
                "opacity" => {
                    let mut matrix = scale(1., 0.);
                    matrix[18] = value.min(1.);
                    matrix
                }
                _ => return Ok(None),
            }
        }
    };
    Ok(Some(Step::Colors(matrix)))
}

const NAMES: [&str; 10] = [
    "blur",
    "brightness",
    "contrast",
    "drop-shadow",
    "grayscale",
    "hue-rotate",
    "invert",
    "opacity",
    "saturate",
    "sepia",
];

/// The steps of a list such as `["blur(4px) brightness(0.5)"]`. Functions Sone
/// does not know are ignored; `src/render/compile.ts` warns about them.
fn steps<'a>(filters: impl Iterator<Item = &'a str>) -> Result<Vec<Step>> {
    let mut out = Vec::new();
    for text in filters {
        for word in words(text) {
            let parts = word.strip_suffix(')').and_then(|w| w.split_once('('));
            let Some((name, args)) = parts else {
                if word.eq_ignore_ascii_case("none") {
                    continue;
                }
                return Err(format!("Invalid filter {text:?}."));
            };
            let name = name.to_ascii_lowercase();
            if NAMES.contains(&name.as_str()) {
                out.extend(function(&name, args)?);
            }
        }
    }
    Ok(out)
}

/// `None` when there is nothing to do.
pub fn parse<'a>(filters: impl Iterator<Item = &'a str>) -> Result<Option<ImageFilter>> {
    let filters = steps(filters)?;
    let filters = filters.iter().filter_map(Step::filter);
    // The first one is applied first, so it is the inner one.
    Ok(
        filters
            .reduce(|inner, outer| image_filters::compose(outer.clone(), inner).unwrap_or(outer)),
    )
}

/// The content of an SVG `<filter>`.
pub fn elements<'a>(filters: impl Iterator<Item = &'a str>, matrix: &Matrix) -> Result<String> {
    let mut out = String::new();
    for step in steps(filters)? {
        if matches!(step, Step::Shadow(_)) {
            // It needs what came before it twice.
            out += "<feOffset result=\"source\"/>";
        }
        out += &step.element(matrix);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_one(text: &str) -> Result<Option<ImageFilter>> {
        parse([text].into_iter())
    }

    #[test]
    fn accepts_every_function() {
        for text in [
            "blur(4px)",
            "blur(1mm) brightness(50%)",
            "drop-shadow(1px 2px 3px rgba(0, 0, 0, 0.5))",
            "drop-shadow(rgb(0 0 0 / 50%) 1px 2px)",
            "hue-rotate(90)",
            "hue-rotate(0.25turn)",
            "contrast() sepia(1)",
            "opacity(0.5)",
        ] {
            assert!(parse_one(text).unwrap().is_some(), "{text}");
        }
        for text in ["none", "", "blur(0)", "blur()", "url(#a)"] {
            assert!(parse_one(text).unwrap().is_none(), "{text}");
        }
    }

    #[test]
    fn rejects_bad_values() {
        for text in [
            "blur(-1px)",
            "blur(10%)",
            "blur(red)",
            "brightness(2px)",
            "sepia(-1)",
            "hue-rotate(1px)",
            "drop-shadow(1px)",
            "drop-shadow(inset 1px 1px)",
            "sepia(1",
        ] {
            assert!(parse_one(text).is_err(), "{text}");
        }
    }
}
