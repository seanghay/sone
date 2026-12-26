//! Where everything ended up, as JSON. `src/render/metadata.ts` describes the
//! format and adds what the engine does not know, such as props.
//!
//! It is written straight to text, as numbers are then as short as they can be
//! without losing anything: `13.772`, not `13.772000312805176`.
use std::fmt::Write;

use skia_safe::Rect;

use crate::{
    layout::Boxed,
    paint::text::frame,
    text::{place, Frame, Paragraph, Placed},
};

pub fn metadata(root: &Boxed) -> String {
    let mut out = String::new();
    node(&mut out, root, 0., 0.);
    out
}

fn node(out: &mut String, item: &Boxed, x: f32, y: f32) {
    let _ = write!(out, r#"{{"id":{},"box":"#, item.node.id);
    numbers(out, &[x, y, item.width, item.height]);
    for (name, rect) in [("margin", item.margin), ("padding", item.padding)] {
        optional(out, name, &[rect.top, rect.right, rect.bottom, rect.left]);
    }
    optional(out, "end", &item.end);
    let effects = item.node.effects.as_ref();
    if let Some(transform) = effects.and_then(|e| e.transform.as_ref()) {
        let m = transform.matrix(Rect::from_xywh(x, y, item.width, item.height));
        out.push_str(r#","transform":"#);
        numbers(
            out,
            &[
                m.scale_x(),
                m.skew_y(),
                m.skew_x(),
                m.scale_y(),
                m.translate_x(),
                m.translate_y(),
            ],
        );
    }
    if !item.children.is_empty() {
        out.push_str(r#","children":"#);
        list(out, &item.children, |out, child| {
            node(out, child, x + child.x, y + child.y);
        });
    }
    if let (Some(layout), Some(text)) = (&item.text, &item.node.text) {
        let font = &layout.style.font;
        out.push_str(r#","size":"#);
        number(out, font.size);
        out.push_str(r#","textScale":"#);
        number(out, font.scale);
        // Positions are reported as if the text was not turned.
        let frame = frame(item, text, 0, (x, y));
        let paragraphs = &layout.flow.paragraphs;
        let placed = place(&layout.flow, &text.options, frame);
        out.push_str(r#","paragraphs":"#);
        list(out, paragraphs.iter().zip(&placed), |out, (item, lines)| {
            let width = frame.width(&layout.flow, item);
            paragraph(out, item, lines, width, &frame)
        });
        let inline = placed
            .iter()
            .flatten()
            .flatten()
            .filter_map(|placed| placed.inline(&frame));
        let floats = layout.flow.floats.iter().map(|float| frame.float(float));
        let inline: Vec<_> = floats.chain(inline).collect();
        if !inline.is_empty() {
            out.push_str(r#","children":"#);
            list(out, inline, |out, (boxed, x, y)| node(out, boxed, x, y));
        }
    }
    out.push('}');
}

fn paragraph(
    out: &mut String,
    paragraph: &Paragraph,
    placed: &[Vec<Placed>],
    width: f32,
    frame: &Frame,
) {
    out.push('[');
    list(
        out,
        paragraph.lines.iter().zip(placed),
        |out, (line, segments)| {
            out.push('[');
            list(out, segments, |out, placed| segment(out, placed, frame));
            for value in [line.width, line.height, line.baseline] {
                out.push(',');
                number(out, value);
            }
            if line.spaces > 0 {
                let _ = write!(out, ",{}", line.spaces);
            }
            out.push(']');
        },
    );
    for value in [width, paragraph.height] {
        out.push(',');
        number(out, value);
    }
    if paragraph.rtl {
        out.push_str(r#","rtl""#);
    }
    out.push(']');
}

/// The style is an index into the document's styles, or -1 for the text node's
/// own, which is left out unless a tab's leader follows it.
fn segment(out: &mut String, placed: &Placed, frame: &Frame) {
    let segment = placed.segment;
    out.push('[');
    string(out, &segment.text);
    let (x, y, width, height) = placed.area(frame);
    for value in [x, y, width, height, segment.ascent] {
        out.push(',');
        number(out, value);
    }
    if segment.style.id >= 0 || segment.leader.is_some() {
        let _ = write!(out, ",{}", segment.style.id);
    }
    if let Some(leader) = &segment.leader {
        out.push(',');
        string(out, leader);
    }
    out.push(']');
}

/// A field that is left out when it is all zeros.
fn optional(out: &mut String, name: &str, values: &[f32]) {
    if values.iter().any(|value| *value != 0.) {
        let _ = write!(out, r#","{name}":"#);
        numbers(out, values);
    }
}

fn numbers(out: &mut String, values: &[f32]) {
    list(out, values, |out, value| number(out, *value));
}

fn number(out: &mut String, value: f32) {
    if value.is_finite() {
        // Adding zero turns -0 into 0.
        let _ = write!(out, "{}", value + 0.);
    } else {
        out.push_str("null");
    }
}

fn string(out: &mut String, text: &str) {
    out.push_str(&serde_json::Value::from(text).to_string());
}

fn list<T>(
    out: &mut String,
    items: impl IntoIterator<Item = T>,
    mut write: impl FnMut(&mut String, T),
) {
    out.push('[');
    for (index, item) in items.into_iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        write(out, item);
    }
    out.push(']');
}

#[cfg(test)]
mod tests {
    use super::*;

    fn written(values: &[f32]) -> String {
        let mut out = String::new();
        numbers(&mut out, values);
        out
    }

    #[test]
    fn numbers_are_short_and_exact() {
        assert_eq!(
            written(&[24., 13.772, 0.1, -0., f32::NAN]),
            "[24,13.772,0.1,0,null]"
        );
        for value in [1. / 3., 55.42, 1e-7, 16_777_216., 3.4e38] {
            let text = written(&[value]);
            let parsed: f32 = text[1..text.len() - 1].parse().unwrap();
            assert_eq!(parsed, value);
        }
    }

    #[test]
    fn zeros_are_left_out() {
        let mut out = String::new();
        optional(&mut out, "margin", &[0., -0.]);
        assert_eq!(out, "");
        optional(&mut out, "margin", &[0., 4.]);
        assert_eq!(out, r#","margin":[0,4]"#);
    }

    #[test]
    fn strings_are_escaped() {
        let mut out = String::new();
        string(&mut out, "a\"\u{1}សួ");
        assert_eq!(out, r#""a\"\u0001សួ""#);
    }
}
