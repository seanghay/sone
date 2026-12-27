//! The weight and style of a font file whose own data is wrong.
//!
//! Skia chooses a file for bold or italic text by what the file says of itself,
//! and has no way to say otherwise. So the file is written again with that part
//! corrected, and everything that reads it later agrees.
use skia_safe::{font_style::Slant, Data, FourByteTag, Typeface};

use super::fonts::no_fonts;
use crate::error::Result;

const OS2: u32 = u32::from_be_bytes(*b"OS/2");
const HEAD: u32 = u32::from_be_bytes(*b"head");
/// A signature, which no longer fits.
const DSIG: u32 = u32::from_be_bytes(*b"DSIG");

/// What the user says a font file is. `None` leaves it to the file.
#[derive(Clone, Copy, Default)]
pub struct Look {
    weight: Option<u16>,
    italic: Option<bool>,
}

impl Look {
    /// A weight of 0 and an empty style are unset.
    pub fn new(weight: u32, style: &str) -> Result<Self> {
        Ok(Self {
            weight: match weight {
                0 => None,
                1..=1000 => Some(weight as u16),
                _ => return Err(format!("Invalid font weight {weight}.")),
            },
            italic: match style {
                "" => None,
                "normal" => Some(false),
                // Skia slants an oblique file once more for italic text.
                "italic" | "oblique" => Some(true),
                _ => return Err(format!("Invalid font style {style:?}.")),
            },
        })
    }

    fn fits(&self, face: &Typeface) -> bool {
        let style = face.font_style();
        let slant = |italic| {
            if italic {
                Slant::Italic
            } else {
                Slant::Upright
            }
        };
        self.weight.is_none_or(|w| i32::from(w) == *style.weight())
            && self.italic.is_none_or(|i| slant(i) == style.slant())
    }

    pub fn apply(&self, face: Typeface) -> Result<Typeface> {
        let axes = face.variation_design_parameters().unwrap_or_default();
        let weights = axes
            .iter()
            .find(|a| a.tag == FourByteTag::from(('w', 'g', 'h', 't')));
        if let (Some(axis), Some(_)) = (weights, self.weight) {
            return Err(format!(
                "It is a variable font with every weight from {} to {}, so leave out its weight.",
                axis.min, axis.max
            ));
        }
        if self.fits(&face) {
            return Ok(face);
        }
        let mut tables = tables(&face);
        if !self.correct(&mut tables) {
            return Err(
                "It has no OS/2 table, which is where its weight and style would be.".into(),
            );
        }
        no_fonts()
            .new_from_data(Data::new_copy(&write(tables)), None)
            .filter(|face| self.fits(face))
            .ok_or_else(|| "Its weight and style cannot be changed.".into())
    }

    /// False if there is no place for it.
    fn correct(&self, tables: &mut Tables) -> bool {
        let Some(os2) = find(tables, OS2, 64) else {
            return false;
        };
        let read = |data: &[u8], at: usize| u16::from_be_bytes([data[at], data[at + 1]]);
        let weight = self.weight.unwrap_or(read(os2, 4));
        let (slanted, was) = (1 | 1 << 9, read(os2, 62));
        let italic = self.italic.unwrap_or(was & slanted != 0);
        let bold = weight >= 600;
        // Bit 0 is italic, 5 bold, 6 neither and 9 oblique.
        let mut flags = was & !(slanted | 1 << 5 | 1 << 6);
        flags |= u16::from(italic) | u16::from(bold) << 5 | u16::from(!italic && !bold) << 6;
        os2[4..6].copy_from_slice(&weight.to_be_bytes());
        os2[62..64].copy_from_slice(&flags.to_be_bytes());
        if let Some(head) = find(tables, HEAD, 46) {
            let flags = read(head, 44) & !3 | u16::from(bold) | u16::from(italic) << 1;
            head[44..46].copy_from_slice(&flags.to_be_bytes());
        }
        true
    }
}

type Tables = [(u32, Vec<u8>)];

fn find(tables: &mut Tables, tag: u32, size: usize) -> Option<&mut Vec<u8>> {
    let found = tables.iter_mut().find(|(own, _)| *own == tag);
    found
        .map(|(_, data)| data)
        .filter(|data| data.len() >= size)
}

/// All parts of a font that still fit once one of them is changed.
pub fn tables(face: &Typeface) -> Vec<(u32, Vec<u8>)> {
    let tags = face.read_table_tags().unwrap_or_default().into_iter();
    tags.filter(|tag| *tag != DSIG)
        .filter_map(|tag| Some((tag, face.copy_table_data(tag)?.to_vec())))
        .collect()
}

/// Put the tables of a font together as a TTF or OTF.
pub fn write(mut tables: Vec<(u32, Vec<u8>)>) -> Vec<u8> {
    tables.sort_by_key(|(tag, _)| *tag);
    let postscript = tables
        .iter()
        .any(|(tag, _)| tag.to_be_bytes()[..3] == *b"CFF");
    let version = if postscript { *b"OTTO" } else { [0, 1, 0, 0] };
    let count = tables.len() as u16;
    // For a search that halves the list each time.
    let steps = count.max(1).ilog2() as u16;
    let range = 16 << steps;
    let mut out = version.to_vec();
    for number in [count, range, steps, count * 16 - range] {
        out.extend(number.to_be_bytes());
    }
    let mut at = 12 + tables.len() * 16;
    for (tag, data) in &tables {
        // Some fonts are only recognized by these sums.
        let sum = data.chunks(4).fold(0u32, |sum, chunk| {
            let mut word = [0; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            sum.wrapping_add(u32::from_be_bytes(word))
        });
        for number in [*tag, sum, at as u32, data.len() as u32] {
            out.extend(number.to_be_bytes());
        }
        at += data.len().next_multiple_of(4);
    }
    for (_, data) in &tables {
        out.extend(data);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn face(file: &str) -> Typeface {
        let bytes = std::fs::read(format!("../../test/fixtures/fonts/{file}")).unwrap();
        no_fonts()
            .new_from_data(Data::new_copy(&bytes), None)
            .unwrap()
    }

    #[test]
    fn changes_what_a_file_says_and_nothing_else() {
        for file in [
            "GeistMono-Regular.ttf",
            "GeistMono-Bold-subset.woff2",
            "Moul-Regular.ttf",
        ] {
            for (weight, style, slant) in [
                (300, "normal", Slant::Upright),
                (700, "italic", Slant::Italic),
                (400, "oblique", Slant::Italic),
            ] {
                let before = face(file);
                let after = Look::new(weight, style)
                    .unwrap()
                    .apply(before.clone())
                    .unwrap();
                assert_eq!(*after.font_style().weight(), weight as i32, "{file}");
                assert_eq!(after.font_style().slant(), slant, "{file}");
                assert_eq!(after.family_name(), before.family_name());
                assert_eq!(after.count_glyphs(), before.count_glyphs());
                let tags = before.read_table_tags().unwrap();
                for tag in tags
                    .into_iter()
                    .filter(|tag| ![OS2, HEAD, DSIG].contains(tag))
                {
                    let table = |face: &Typeface| face.copy_table_data(tag).map(|d| d.to_vec());
                    assert!(table(&after) == table(&before), "{file} {tag:x}");
                }
            }
        }
    }

    #[test]
    fn keeps_what_is_not_given() {
        let italic = Look::new(0, "italic")
            .unwrap()
            .apply(face("GeistMono-Bold.ttf"));
        let italic = italic.unwrap();
        assert_eq!(*italic.font_style().weight(), 700);
        let light = Look::new(300, "").unwrap().apply(italic).unwrap();
        assert_eq!(light.font_style().slant(), Slant::Italic);
    }

    #[test]
    fn leaves_the_weight_to_variable_fonts() {
        let khmer = face("NotoSansKhmer.ttf");
        let error = Look::new(700, "")
            .unwrap()
            .apply(khmer.clone())
            .unwrap_err();
        assert!(error.contains("every weight from 100 to 900"), "{error}");
        let italic = Look::new(0, "italic").unwrap().apply(khmer).unwrap();
        assert_eq!(italic.font_style().slant(), Slant::Italic);
        assert!(Look::new(1001, "").is_err() && Look::new(0, "bold").is_err());
    }
}
