//! The order of text that is written from right to left, in whole or in part, by
//! [Unicode's rules](https://www.unicode.org/reports/tr9/). They are about whole
//! paragraphs, whatever spans these consist of.
use std::{ffi::c_void, ptr};

// As in `breaks.rs`: part of the ICU that Skia is built with.
extern "C" {
    #[cfg_attr(windows, link_name = "ubidi_open_78")]
    fn ubidi_open() -> *mut c_void;
    #[cfg_attr(windows, link_name = "ubidi_close_78")]
    fn ubidi_close(bidi: *mut c_void);
    #[cfg_attr(windows, link_name = "ubidi_setPara_78")]
    fn ubidi_setPara(
        bidi: *mut c_void,
        text: *const u16,
        length: i32,
        level: u8,
        levels: *mut u8,
        status: *mut i32,
    );
    #[cfg_attr(windows, link_name = "ubidi_getLevels_78")]
    fn ubidi_getLevels(bidi: *mut c_void, status: *mut i32) -> *const u8;
}

/// Letters that are written from right to left.
pub fn is_rtl(c: char) -> bool {
    matches!(c, '\u{590}'..='\u{8ff}' | '\u{fb1d}'..='\u{fdff}' | '\u{fe70}'..='\u{fefc}')
        || matches!(c, '\u{10800}'..='\u{10fff}' | '\u{1e800}'..='\u{1efff}')
}

/// Characters that are not seen, but change the direction of others.
fn is_control(c: char) -> bool {
    matches!(c, '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

/// Whether all of a text goes from left to right.
pub fn is_plain(text: &str) -> bool {
    text.is_ascii() || !text.chars().any(|c| is_rtl(c) || is_control(c))
}

/// How deep each byte of a paragraph is nested: even levels go from left to right,
/// odd ones from right to left. A part can have a direction of its own, and then
/// it also has the level that it is at as a whole.
pub fn levels<'a>(
    parts: impl Iterator<Item = (&'a str, Option<bool>)> + Clone,
    rtl: bool,
) -> (Vec<u8>, Vec<Option<u8>>) {
    let base = u8::from(rtl);
    let mut units = Vec::new();
    for (text, own) in parts.clone() {
        // The same as `unicode-bidi: isolate` in CSS.
        units.extend(own.map(|rtl| if rtl { 0x2067 } else { 0x2066 }));
        units.extend(text.encode_utf16());
        units.extend(own.map(|_| 0x2069));
    }
    let found = resolve(&units, base).unwrap_or_else(|| vec![base; units.len()]);

    let mut out = Vec::with_capacity(units.len());
    let mut whole = Vec::new();
    let mut at = 0;
    for (text, own) in parts {
        whole.push(own.map(|_| found[at]));
        at += usize::from(own.is_some());
        for c in text.chars() {
            out.extend(std::iter::repeat_n(found[at], c.len_utf8()));
            at += c.len_utf16();
        }
        at += usize::from(own.is_some());
    }
    (out, whole)
}

fn resolve(units: &[u16], base: u8) -> Option<Vec<u8>> {
    if units.is_empty() {
        return None;
    }
    let length = i32::try_from(units.len()).ok()?;
    let mut status = 0;
    // SAFETY: plain ICU calls. `units` outlives them, and the levels are copied
    // before what they belong to is closed. A positive status is an error.
    unsafe {
        let bidi = ubidi_open();
        if bidi.is_null() {
            return None;
        }
        let text = units.as_ptr();
        ubidi_setPara(bidi, text, length, base, ptr::null_mut(), &mut status);
        let levels = match status > 0 {
            true => ptr::null(),
            false => ubidi_getLevels(bidi, &mut status),
        };
        let found = (status <= 0 && !levels.is_null())
            .then(|| std::slice::from_raw_parts(levels, units.len()).to_vec());
        ubidi_close(bidi);
        found
    }
}

/// The parts of a line from left to right, by their levels.
pub fn order(levels: &[u8]) -> Vec<usize> {
    let mut out: Vec<usize> = (0..levels.len()).collect();
    let highest = levels.iter().copied().max().unwrap_or(0);
    for level in (1..=highest).rev() {
        let mut from = 0;
        while from < out.len() {
            let deep = |at: &usize| levels[out[*at]] >= level;
            let Some(start) = (from..out.len()).find(deep) else {
                break;
            };
            let end = (start..out.len()).find(|at| !deep(at)).unwrap_or(out.len());
            out[start..end].reverse();
            from = end;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(parts: &[(&str, Option<bool>)], rtl: bool) -> String {
        let (levels, _) = levels(parts.iter().copied(), rtl);
        let text: String = parts.iter().map(|(text, _)| *text).collect();
        let digits = text.char_indices().map(|(at, _)| levels[at].to_string());
        digits.collect()
    }

    #[test]
    fn finds_the_direction_of_every_letter() {
        assert_eq!(of(&[("ab אב גד cd", None)], false), "00011111000");
        assert_eq!(of(&[("ab אב", None)], true), "22111");
        assert_eq!(of(&[("אב 12 גד", None)], false), "11122111");
        // Whatever the spans are.
        assert_eq!(of(&[("ab אב", None), (" גד", None)], false), "00011111");
        assert_eq!(of(&[], true), "");
    }

    #[test]
    fn a_part_can_have_its_own() {
        assert_eq!(of(&[("a ", None), ("b!", Some(true))], false), "0021");
        assert_eq!(of(&[("אב", None), ("גד", Some(false))], false), "1133");
        let parts = [("אב", None), ("a", Some(false)), ("גד", None)];
        assert_eq!(levels(parts.into_iter(), false).1, [None, Some(1), None]);
    }

    #[test]
    fn puts_parts_in_the_order_they_are_seen() {
        assert_eq!(order(&[0, 0, 0]), [0, 1, 2]);
        assert_eq!(order(&[1, 1, 1]), [2, 1, 0]);
        assert_eq!(order(&[0, 1, 1, 0]), [0, 2, 1, 3]);
        assert_eq!(order(&[1, 2, 2, 1]), [3, 1, 2, 0]);
        assert_eq!(order(&[]), [0; 0]);
    }

    #[test]
    fn knows_plain_text() {
        assert!(is_plain("Hello, សួស្តី 你好"));
        assert!(!is_plain("a\u{202e}b"));
        assert!(!is_plain("שלום"));
    }
}
