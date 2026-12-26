//! CSS colour strings.
use skia_safe::Color4f;

const TRANSPARENT: Color4f = Color4f::new(0., 0., 0., 0.);
const BLACK: Color4f = Color4f::new(0., 0., 0., 1.);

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

/// A number, or a percentage as a fraction.
pub fn fraction(value: &str) -> Option<f32> {
    let number = parse_float(value)?;
    Some(if value.trim_end().ends_with('%') {
        number / 100.
    } else {
        number
    })
}

fn channel(value: &str) -> f32 {
    let number = fraction(value).unwrap_or(0.);
    let scale = if value.ends_with('%') { 1. } else { 255. };
    (number / scale).clamp(0., 1.)
}

fn hex(digits: &str) -> Option<Color4f> {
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
    let [r, g, b, a] = rgba.to_be_bytes().map(|c| c as f32 / 255.);
    Some(Color4f::new(r, g, b, a))
}

fn hsl(h: f32, s: f32, l: f32, a: f32) -> Color4f {
    let hue = h.rem_euclid(360.) / 360.;
    let (s, l) = (s.clamp(0., 1.), l.clamp(0., 1.));
    if s == 0. {
        return Color4f::new(l, l, l, a);
    }
    let q = if l < 0.5 { l * (1. + s) } else { l + s - l * s };
    let p = 2. * l - q;
    let channel = |t: f32| {
        let t = t.rem_euclid(1.);
        if t < 1. / 6. {
            p + (q - p) * 6. * t
        } else if t < 0.5 {
            q
        } else if t < 2. / 3. {
            p + (q - p) * (2. / 3. - t) * 6.
        } else {
            p
        }
    };
    Color4f::new(
        channel(hue + 1. / 3.),
        channel(hue),
        channel(hue - 1. / 3.),
        a,
    )
}

/// Parse a CSS colour. Unrecognised input is opaque black, not an error.
/// Whether a fill is a colour rather than a gradient.
pub fn is_color(value: &str) -> bool {
    !value.contains("gradient(")
}

pub fn parse(value: &str) -> Color4f {
    let key = value.trim().to_ascii_lowercase();
    if key == "transparent" || key == "none" {
        return TRANSPARENT;
    }
    if let Some(digits) = key.strip_prefix('#') {
        return hex(digits).unwrap_or(BLACK);
    }
    if let Ok(index) = NAMED.binary_search_by_key(&key.as_str(), |(name, _)| name) {
        let [_, r, g, b] = NAMED[index].1.to_be_bytes().map(|c| c as f32 / 255.);
        return Color4f::new(r, g, b, 1.);
    }
    let args: Vec<&str> = match (key.find('('), key.rfind(')')) {
        (Some(open), Some(close)) if open < close => key[open + 1..close]
            .split([',', '/'])
            .map(str::trim)
            .filter(|part| !part.is_empty())
            .collect(),
        _ => return BLACK,
    };
    let [x, y, z, ..] = args[..] else {
        return BLACK;
    };
    let alpha = args.get(3).and_then(|a| fraction(a)).unwrap_or(1.);
    let alpha = alpha.clamp(0., 1.);
    if key.starts_with("rgb") {
        Color4f::new(channel(x), channel(y), channel(z), alpha)
    } else if key.starts_with("hsl") {
        let number = |v| parse_float(v).unwrap_or(0.);
        hsl(number(x), number(y) / 100., number(z) / 100., alpha)
    } else {
        BLACK
    }
}

/// Sorted for binary search. Mirrors `src/color.ts`.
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
        let c = parse(value);
        [c.r, c.g, c.b, c.a]
    }

    #[test]
    fn accepts_every_css_form() {
        let red = [1f32, 0., 0., 1.];
        for form in [
            "#f00",
            "#ff0000",
            "red",
            " RED ",
            "rgb(255, 0, 0)",
            "rgb(100%, 0%, 0%)",
            "hsl(0, 100%, 50%)",
            "hsl(360, 100%, 50%)",
        ] {
            let near = rgba(form)
                .iter()
                .zip(red)
                .all(|(a, b)| (a - b).abs() < 1e-6);
            assert!(near, "{form}");
        }
        assert_eq!(rgba("rgba(255,0,0,50%)")[3], 0.5);
        assert_eq!(rgba("#f008")[3], 136. / 255.);
        assert_eq!(rgba("transparent"), [0.; 4]);
    }

    #[test]
    fn malformed_input_is_black() {
        for bad in [
            "",
            "nope",
            "rgb(",
            "rgb(1)",
            "#12",
            "#gggggg",
            ")(",
            "#\u{1794}\u{1794}",
        ] {
            assert_eq!(rgba(bad), [0., 0., 0., 1.], "{bad}");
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
