//! CSS filter functions as Skia image filters.
use skia_safe::{color_filters, image_filters, ImageFilter, TileMode};

use crate::engine::css::color::{self, parse_float};

/// `10px`, `10`, `50%` or `0.5`.
fn amount(value: &str) -> f32 {
    let number = parse_float(value).unwrap_or(f32::NAN);
    if value.trim().ends_with('%') {
        number / 100.
    } else {
        number
    }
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

fn function(name: &str, args: &str) -> Option<ImageFilter> {
    let value = amount(args);
    let matrix = match name {
        "blur" => {
            let sigma = value / 2.;
            return if sigma > 0. {
                image_filters::blur((sigma, sigma), TileMode::Decal, None, None)
            } else {
                None
            };
        }
        "drop-shadow" => {
            let parts: Vec<&str> = args.split_whitespace().collect();
            let part = |i: usize| parts.get(i).map_or(0., |v| amount(v));
            let sigma = part(2) / 2.;
            let color = match parts.get(3..) {
                Some(rest) if !rest.is_empty() => color::parse(&rest.join(" ")),
                _ => color::parse("black"),
            };
            return image_filters::drop_shadow(
                (part(0), part(1)),
                (sigma, sigma),
                color,
                None,
                None,
                None,
            );
        }
        "brightness" => scale(value, 0.),
        "contrast" => scale(value, 0.5 * (1. - value)),
        "invert" => scale(1. - 2. * value, value),
        "saturate" => mix([GRAY; 3], 1. - value),
        "grayscale" => mix([GRAY; 3], value),
        "sepia" => mix(SEPIA, value),
        "hue-rotate" => hue_rotate(parse_float(args)?),
        "opacity" => {
            let mut matrix = scale(1., 0.);
            matrix[18] = value;
            matrix
        }
        _ => return None,
    };
    let filter = color_filters::matrix_row_major(&matrix, None);
    image_filters::color_filter(filter, None, None)
}

/// Combine a list such as `["blur(4px) brightness(0.5)"]`. Functions Sone does
/// not know are ignored; `src/compile.ts` warns about them.
pub fn parse<'a>(filters: impl Iterator<Item = &'a str>) -> Option<ImageFilter> {
    let mut out: Option<ImageFilter> = None;
    for mut rest in filters {
        while let Some((head, tail)) = rest.split_once('(') {
            let Some((args, tail)) = tail.split_once(')') else {
                break;
            };
            rest = tail;
            let name = head
                .rsplit(|c: char| !c.is_ascii_alphabetic() && c != '-')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            let Some(next) = function(&name, args) else {
                continue;
            };
            out = match out {
                Some(filter) => image_filters::compose(filter, next),
                None => Some(next),
            };
        }
    }
    out
}
