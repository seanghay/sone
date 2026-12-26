//! Text in lines from top to bottom.
//!
//! A line is laid out as any other and then turned by 90°, which is right for
//! Latin and Mongolian. Chinese, Japanese and Korean letters stay upright, so
//! they are turned back, each in the middle of the line. SkParagraph knows
//! nothing of this, but it does give the glyphs that fonts have for it.
use std::{collections::HashMap, rc::Rc};

use skia_safe::{Font, GlyphId, Paint, Point, Typeface};

use super::{
    breaks,
    fonts::{Fonts, Shape},
};
use crate::{
    doc::{FontSpec, Tracking},
    error::Result,
    paint::pdf::Run,
};

/// Glyphs for lines from top to bottom, such as those of brackets.
const VERT: ([u8; 4], i32) = (*b"vert", 1);

type Ranges = [(u32, u32)];

fn is_in(ranges: &Ranges, c: char) -> bool {
    let c = c as u32;
    let next = ranges.partition_point(|(first, _)| *first <= c);
    next > 0 && c <= ranges[next - 1].1
}

/// Where the letters of a face are when they are upright, in em.
pub struct Heights {
    em: f32,
    /// The table with a height and the space at the top for each glyph, and the
    /// number of those that have a height of their own.
    heights: Option<(Vec<u8>, usize)>,
    /// How far the top is above the baseline, where the font says.
    tops: Option<(HashMap<GlyphId, f32>, f32)>,
    /// How far the top of the square of a letter is above the baseline.
    top: f32,
    varies: bool,
}

fn number(table: &[u8], at: usize) -> Option<i16> {
    let bytes = table.get(at..at + 2)?;
    Some(i16::from_be_bytes([bytes[0], bytes[1]]))
}

impl Heights {
    fn of(face: &Typeface) -> Self {
        let table = |tag: &[u8; 4]| face.copy_table_data(u32::from_be_bytes(*tag));
        let em = face.units_per_em().unwrap_or(1000).max(1) as f32;
        let count = table(b"vhea").and_then(|table| number(&table, 34));
        let count = count.map_or(0, |count| count as u16 as usize);
        let heights = table(b"vmtx").filter(|table| count > 0 && table.len() >= count * 4);
        let tops = table(b"VORG").and_then(|table| {
            let usual = number(&table, 4)? as f32 / em;
            let own = (0..number(&table, 6)? as u16 as usize).map_while(|index| {
                let at = 8 + index * 4;
                Some((
                    number(&table, at)? as u16,
                    number(&table, at + 2)? as f32 / em,
                ))
            });
            Some((own.collect(), usual))
        });
        let edges = table(b"OS/2").and_then(|table| {
            let (above, below) = (number(&table, 68)?, number(&table, 70)?);
            Some((above as f32 / em, below as f32 / em)).filter(|(a, b)| a > b)
        });
        let (above, below) = edges.unwrap_or_else(|| {
            let (_, metrics) = Font::from_typeface(face.clone(), 1.).metrics();
            (-metrics.ascent, -metrics.descent)
        });
        Self {
            em,
            heights: heights.map(|table| (table.to_vec(), count)),
            tops,
            top: (above + below + 1.) / 2.,
            varies: table(b"fvar").is_some(),
        }
    }

    /// How high a glyph is with the space around it, and how far its top is
    /// above the baseline.
    fn get(&self, glyph: GlyphId, font: &Font) -> (f32, f32) {
        let (mut height, mut gap) = (1., None);
        if let Some((table, count)) = &self.heights {
            let index = glyph as usize;
            let own = index.min(count - 1) * 4;
            height = number(table, own).map_or(1., |n| n as u16 as f32 / self.em);
            gap = match index < *count {
                true => number(table, own + 2),
                false => number(table, count * 4 + (index - count) * 2),
            };
        }
        if let Some((own, usual)) = &self.tops {
            return (height, own.get(&glyph).copied().unwrap_or(*usual));
        }
        // The gap is that of the default weight, so it does not fit the others.
        let gap = gap.filter(|_| !self.varies || height != 1.);
        let top = gap.and_then(|gap| {
            let path = Font::from_typeface(font.typeface(), 1000.).get_path(glyph)?;
            let edge = -path.bounds().top / 1000.;
            (!path.is_empty()).then_some(gap as f32 / self.em + edge)
        });
        (height, top.unwrap_or(self.top))
    }
}

/// Upright letters below each other, from the middle of the top of the first.
struct Column {
    runs: Vec<Run>,
    /// Where each byte of the text is, and the end.
    advances: Vec<f32>,
}

impl Fonts {
    fn heights(&mut self, face: &Typeface) -> Rc<Heights> {
        if self.heights.len() > 64 {
            self.heights.clear();
        }
        let heights = self.heights.entry(face.unique_id());
        heights
            .or_insert_with(|| Rc::new(Heights::of(face)))
            .clone()
    }

    /// The ends of the parts of a text that are upright or not.
    fn parts(&mut self, spec: &FontSpec, text: &str) -> Result<Vec<(usize, bool)>> {
        let mut parts: Vec<(usize, bool)> = Vec::new();
        let (plain, vert) = (spec.lying(), spec.upright());
        let mut start = 0;
        for end in breaks::graphemes(text).into_iter().chain([text.len()]) {
            let letter = &text[start..end];
            let upright = match letter.chars().next() {
                Some(c) if is_in(CHANGED, c) => self.covers(&plain, &vert, letter)?,
                Some(c) => is_in(UPRIGHT, c),
                None => false,
            };
            match parts.last_mut() {
                Some(last) if last.1 == upright => last.0 = end,
                _ => parts.push((end, upright)),
            }
            start = end;
        }
        Ok(parts)
    }

    fn column(&mut self, spec: &FontSpec, text: &str) -> Result<Column> {
        let mut runs = Vec::new();
        let mut paragraph = self.build(&spec.upright(), text, false, &Paint::default())?;
        paragraph.visit(|_, run| {
            let Some(run) = run else { return };
            let mut font = run.font().clone();
            font.set_scale_x(font.scale_x() * spec.scale);
            runs.push(Run {
                font,
                ids: run.glyphs().to_vec(),
                positions: run.positions()[..run.count()].to_vec(),
                starts: run.utf8_starts()[..run.count()].to_vec(),
                origin: Point::default(),
                upright: true,
            });
        });

        let spacing = spec.letter_spacing();
        let mut heights = vec![None; text.len() + 1];
        let mut top = 0.;
        for run in &mut runs {
            let of_face = self.heights(&run.font.typeface());
            let mut widths = vec![0.; run.ids.len()];
            run.font.get_widths(&run.ids, &mut widths);
            let mut first = 0;
            while first < run.ids.len() {
                let start = run.starts[first];
                let rest = &run.starts[first..];
                let next = first + rest.iter().take_while(|at| **at == start).count();
                // Marks are placed around the letter, which is the widest.
                let letter = (first..next).max_by(|a, b| widths[*a].total_cmp(&widths[*b]));
                let letter = letter.unwrap_or(first);
                let (height, edge) = of_face.get(run.ids[letter], &run.font);
                let from = run.positions[letter].x;
                let baseline = top + spacing / 2. + edge * spec.size;
                for position in &mut run.positions[first..next] {
                    position.x = (position.x - from) * spec.scale - widths[letter] / 2.;
                    position.y += baseline;
                }
                let height = height * spec.size + spacing;
                heights[start as usize] = Some(height);
                top += height;
                first = next;
            }
        }
        // There are no glyphs for the spaces at the end.
        for (at, _) in text.char_indices().skip(text.trim_end().chars().count()) {
            heights[at].get_or_insert(spec.size + spacing);
        }
        let mut total = 0.;
        let advance = |height: Option<f32>| {
            let from = total;
            total += height.unwrap_or(0.);
            from
        };
        let advances = heights.into_iter().map(advance).collect();
        Ok(Column { runs, advances })
    }

    /// The advances of a text in a line from top to bottom.
    pub(super) fn standing(&mut self, spec: &FontSpec, text: &str) -> Result<Shape> {
        let mut advances = vec![0.];
        let mut start = 0;
        for (end, upright) in self.parts(spec, text)? {
            let part = &text[start..end];
            let from = advances.pop().unwrap_or(0.);
            if upright {
                let column = self.column(spec, part)?;
                advances.extend(column.advances.iter().map(|at| from + at));
            } else {
                let shape = self.shape(&spec.lying(), part)?;
                advances.extend(shape.advances().iter().map(|at| from + at));
            }
            start = end;
        }
        Ok(Shape::advancing(advances))
    }

    /// The glyphs of a text in such a line, which starts at (0, 0) and is as high
    /// as the font.
    pub(super) fn standing_runs(
        &mut self,
        spec: &FontSpec,
        text: &str,
        rtl: bool,
    ) -> Result<Vec<Run>> {
        let (ascent, descent) = self.metrics(spec)?;
        let ends = self.parts(spec, text)?;
        let starts = [0].into_iter().chain(ends.iter().map(|part| part.0));
        let mut parts: Vec<_> = starts.zip(ends.iter().copied()).collect();
        if rtl {
            parts.reverse();
        }
        let (mut out, mut along) = (Vec::new(), 0.);
        for (start, (end, upright)) in parts {
            let part = &text[start..end];
            let (mut runs, length) = if upright {
                let column = self.column(spec, part)?;
                (column.runs, column.advances[part.len()])
            } else {
                let lying = spec.lying();
                let runs = self.runs(&lying, part, rtl)?.to_vec();
                (runs, self.shape(&lying, part)?.width(0, part.len()))
            };
            for run in &mut runs {
                run.origin = match upright {
                    true => Point::new(along, (ascent + descent) / 2.),
                    false => Point::new(run.origin.x + along, ascent),
                };
                run.starts.iter_mut().for_each(|at| *at += start as u32);
            }
            out.append(&mut runs);
            along += length;
        }
        Ok(out)
    }
}

impl FontSpec {
    /// For the parts of a vertical line that are turned with it.
    fn lying(&self) -> Self {
        self.with(|font| font.vertical = false)
    }

    /// For the parts that are not.
    fn upright(&self) -> Self {
        self.with(|font| {
            font.vertical = false;
            font.features.push(VERT);
            (font.tracking, font.word_spacing) = (Tracking::Px(0.), 0.);
        })
    }
}

/// What is upright in vertical lines: `U` and `Tu` in Unicode's
/// VerticalOrientation-18.0.0.txt.
#[rustfmt::skip]
const UPRIGHT: &Ranges = &[
    (0xa7, 0xa7),
    (0xa9, 0xa9),
    (0xae, 0xae),
    (0xb1, 0xb1),
    (0xbc, 0xbe),
    (0xd7, 0xd7),
    (0xf7, 0xf7),
    (0x2ea, 0x2eb),
    (0x1100, 0x11ff),
    (0x1401, 0x167f),
    (0x18b0, 0x18ff),
    (0x2016, 0x2016),
    (0x2020, 0x2021),
    (0x2030, 0x2031),
    (0x203b, 0x203c),
    (0x2042, 0x2042),
    (0x2047, 0x2049),
    (0x2051, 0x2051),
    (0x2065, 0x2065),
    (0x20dd, 0x20e0),
    (0x20e2, 0x20e4),
    (0x2100, 0x2101),
    (0x2103, 0x2109),
    (0x210f, 0x210f),
    (0x2113, 0x2114),
    (0x2116, 0x2117),
    (0x211e, 0x2123),
    (0x2125, 0x2125),
    (0x2127, 0x2127),
    (0x2129, 0x2129),
    (0x212e, 0x212e),
    (0x2135, 0x213f),
    (0x2145, 0x214a),
    (0x214c, 0x214d),
    (0x214f, 0x2189),
    (0x218c, 0x218f),
    (0x221e, 0x221e),
    (0x2234, 0x2235),
    (0x2300, 0x2307),
    (0x230c, 0x231f),
    (0x2324, 0x2328),
    (0x232b, 0x232b),
    (0x237d, 0x239a),
    (0x23be, 0x23cd),
    (0x23cf, 0x23cf),
    (0x23d1, 0x23db),
    (0x23e2, 0x2422),
    (0x2424, 0x24ff),
    (0x25a0, 0x2619),
    (0x2620, 0x2767),
    (0x2776, 0x2793),
    (0x2b12, 0x2b2f),
    (0x2b50, 0x2b59),
    (0x2b97, 0x2b97),
    (0x2bb8, 0x2bd1),
    (0x2bd3, 0x2beb),
    (0x2bf0, 0x2bff),
    (0x2e50, 0x2e51),
    (0x2e80, 0x3007),
    (0x3012, 0x3013),
    (0x3020, 0x302f),
    (0x3031, 0x309f),
    (0x30a1, 0x30fb),
    (0x30fd, 0xa4cf),
    (0xa960, 0xa97f),
    (0xac00, 0xd7ff),
    (0xe000, 0xfaff),
    (0xfe10, 0xfe1f),
    (0xfe30, 0xfe48),
    (0xfe50, 0xfe57),
    (0xfe5f, 0xfe62),
    (0xfe67, 0xfe6f),
    (0xff01, 0xff07),
    (0xff0a, 0xff0c),
    (0xff0e, 0xff19),
    (0xff1f, 0xff3a),
    (0xff3c, 0xff3c),
    (0xff3e, 0xff3e),
    (0xff40, 0xff5a),
    (0xffe0, 0xffe2),
    (0xffe4, 0xffe7),
    (0xfff0, 0xfff8),
    (0xfffc, 0xfffd),
    (0x10980, 0x1099f),
    (0x11580, 0x115ff),
    (0x11a00, 0x11abf),
    (0x13000, 0x1467f),
    (0x16fe0, 0x191df),
    (0x1aff0, 0x1b2ff),
    (0x1cec0, 0x1cedc),
    (0x1cee0, 0x1cef0),
    (0x1cefe, 0x1cfcf),
    (0x1d000, 0x1d1ff),
    (0x1d250, 0x1d281),
    (0x1d2e0, 0x1d37f),
    (0x1d800, 0x1daaf),
    (0x1f000, 0x1f7ff),
    (0x1f900, 0x1faff),
    (0x20000, 0x2fffd),
    (0x30000, 0x3fffd),
    (0xf0000, 0xffffd),
    (0x100000, 0x10fffd),
];

/// What is upright if the font has a glyph for that, and turned otherwise: `Tr`.
#[rustfmt::skip]
const CHANGED: &Ranges = &[
    (0x2018, 0x2019),
    (0x201c, 0x201d),
    (0x2329, 0x232a),
    (0x3008, 0x3011),
    (0x3014, 0x301f),
    (0x3030, 0x3030),
    (0x30a0, 0x30a0),
    (0x30fc, 0x30fc),
    (0xfe59, 0xfe5e),
    (0xff08, 0xff09),
    (0xff1a, 0xff1b),
    (0xff3b, 0xff3b),
    (0xff3d, 0xff3d),
    (0xff3f, 0xff3f),
    (0xff5b, 0xff60),
    (0xffe3, 0xffe3),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_are_upright_or_not() {
        let upright = |c| (is_in(UPRIGHT, c), is_in(CHANGED, c));
        for c in [
            '日', 'あ', '、', '한', '！', '\u{fffc}', '😀', '㍿', '\u{3000}',
        ] {
            assert_eq!(upright(c), (true, false), "{c}");
        }
        for c in ['「', '（', 'ー', '“', '：'] {
            assert_eq!(upright(c), (false, true), "{c}");
        }
        for c in ['a', '1', ' ', 'ខ', 'ᠮ', 'ب', '…', '\0', '\u{10ffff}'] {
            assert_eq!(upright(c), (false, false), "{c}");
        }
    }

    #[test]
    fn ranges_are_in_order() {
        for ranges in [UPRIGHT, CHANGED] {
            assert!(ranges.iter().all(|(first, last)| first <= last));
            assert!(ranges.windows(2).all(|pair| pair[0].1 < pair[1].0));
        }
    }
}
