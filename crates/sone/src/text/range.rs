//! A font file for some characters only, as with `unicode-range` in CSS.
//!
//! Skia takes a character from the first font that has it. So the file is written
//! again with a list of characters that has no others.
use skia_safe::{Data, Typeface};

use super::{
    fonts::no_fonts,
    look::{tables, write},
};
use crate::error::Result;

const CMAP: u32 = u32::from_be_bytes(*b"cmap");
const LAST: u32 = char::MAX as u32;

/// Characters from the first to the last, in order and apart from each other.
#[derive(Clone, PartialEq, Debug)]
pub struct Ranges(Vec<(u32, u32)>);

impl Ranges {
    /// Such as `U+17E0-17E9, U+30-39` or `U+4??`.
    pub fn parse(text: &str) -> Result<Self> {
        let one = |part: &str| {
            let part = part.trim();
            let range = part.strip_prefix(['U', 'u'])?.strip_prefix('+')?;
            let number = |digits: &str| {
                let valid = (1..=6).contains(&digits.len());
                let digits = Some(digits).filter(|_| valid)?;
                // `from_str_radix` would take a sign.
                let hex = digits.bytes().all(|b| b.is_ascii_hexdigit());
                u32::from_str_radix(digits, 16).ok().filter(|_| hex)
            };
            let (first, last) = match range.split_once('-') {
                Some((first, last)) => (number(first)?, number(last)?),
                None => {
                    let known = range.trim_end_matches('?').len();
                    let (low, high) = (range.replace('?', "0"), range.replace('?', "F"));
                    let whole = !range[..known].contains('?');
                    (number(&low).filter(|_| whole)?, number(&high)?)
                }
            };
            (first <= last && last <= LAST).then_some((first, last))
        };
        let parts: Option<Vec<_>> = text.split(',').map(one).collect();
        let mut parts = parts.ok_or_else(|| {
            format!("Its unicodeRange must be like \"U+17E0-17E9, U+30-39\", not {text:?}.")
        })?;
        parts.sort_unstable();
        let mut out: Vec<(u32, u32)> = Vec::with_capacity(parts.len());
        for (first, last) in parts {
            match out.last_mut().filter(|before| first <= before.1 + 1) {
                Some(before) => before.1 = before.1.max(last),
                None => out.push((first, last)),
            }
        }
        Ok(Self(out))
    }

    pub fn contains(&self, c: char) -> bool {
        let c = c as u32;
        self.0
            .iter()
            .any(|(first, last)| (*first..=*last).contains(&c))
    }

    /// Always the same for the same characters.
    pub fn key(&self) -> String {
        let part = |(first, last): &(u32, u32)| format!("{first:x}-{last:x}");
        self.0.iter().map(part).collect::<Vec<_>>().join(",")
    }

    /// The font with these characters and no others.
    pub fn apply(&self, face: &Typeface) -> Result<Typeface> {
        // Neighbours whose glyphs are neighbours too.
        let mut groups: Vec<[u32; 3]> = Vec::new();
        for (first, last) in &self.0 {
            for c in *first..=*last {
                let glyph = u32::from(face.unichar_to_glyph(c as i32));
                if glyph == 0 {
                    continue;
                }
                match groups.last_mut() {
                    Some([from, to, start]) if *to + 1 == c && *start + c - *from == glyph => {
                        *to = c;
                    }
                    _ => groups.push([c, c, glyph]),
                }
            }
        }
        if groups.is_empty() {
            return Err("It has none of the characters in its unicodeRange.".into());
        }
        let mut tables = tables(face);
        tables.retain(|(tag, _)| *tag != CMAP);
        tables.push((CMAP, table(&groups)));
        no_fonts()
            .new_from_data(Data::new_copy(&write(tables)), None)
            .ok_or_else(|| "Its characters cannot be limited.".into())
    }
}

/// A `cmap` table with one list, of format 12.
fn table(groups: &[[u32; 3]]) -> Vec<u8> {
    const HEADER: u32 = 12;
    let mut out = Vec::with_capacity(28 + groups.len() * 12);
    // Its version, the number of lists, and that this one is for all of Unicode.
    for number in [0u16, 1, 3, 10] {
        out.extend(number.to_be_bytes());
    }
    out.extend(HEADER.to_be_bytes());
    out.extend([0, 12, 0, 0]);
    let count = groups.len() as u32;
    for number in [16 + count * 12, 0, count] {
        out.extend(number.to_be_bytes());
    }
    for number in groups.iter().flatten() {
        out.extend(number.to_be_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ranges(text: &str) -> Vec<(u32, u32)> {
        Ranges::parse(text).unwrap().0
    }

    #[test]
    fn reads_ranges_as_css_does() {
        assert_eq!(ranges("U+26"), [(0x26, 0x26)]);
        assert_eq!(
            ranges("u+17e0-17E9 , U+30-39"),
            [(0x30, 0x39), (0x17e0, 0x17e9)]
        );
        assert_eq!(ranges("U+4??"), [(0x400, 0x4ff)]);
        assert_eq!(ranges("U+0-7F, U+80, U+50-90"), [(0, 0x90)]);
        for bad in [
            "",
            "26",
            "U+",
            "U+G",
            "U+39-30",
            "U+110000",
            "U+1-2-3",
            "U+?4",
            "U++26",
            "U+26,",
            "U+1234567",
            "U+4?-5?",
        ] {
            assert!(Ranges::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn keeps_the_glyphs_of_these_characters_only() {
        for file in [
            "NotoSansKhmer.ttf",
            "GeistMono-Bold.ttf",
            "Moul-Regular.ttf",
        ] {
            let bytes = std::fs::read(format!("../../test/fixtures/fonts/{file}")).unwrap();
            let face = no_fonts()
                .new_from_data(Data::new_copy(&bytes), None)
                .unwrap();
            let some = Ranges::parse("U+30-39, U+61, U+17E0-17E9").unwrap();
            let limited = some.apply(&face).unwrap();
            assert_eq!(limited.count_glyphs(), face.count_glyphs());
            let mut found = 0;
            for c in 0..0x2_0000 {
                let expected = match some.contains(char::from_u32(c).unwrap_or(' ')) {
                    true => face.unichar_to_glyph(c as i32),
                    false => 0,
                };
                assert_eq!(limited.unichar_to_glyph(c as i32), expected, "{file} {c:x}");
                found += u32::from(expected != 0);
            }
            assert!(found > 1, "{file}");
            let none = Ranges::parse("U+E000").unwrap();
            assert!(none.apply(&face).is_err());
        }
    }
}
