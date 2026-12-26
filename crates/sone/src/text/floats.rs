//! Boxes at one side of the text, which flows around them.
use std::rc::Rc;

use super::Inline;
use crate::layout::Boxed;

/// Slack when comparing, as adding up is not exact.
const EPSILON: f32 = 0.01;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Side {
    Left,
    Right,
}

impl Side {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            _ => None,
        }
    }
}

/// A box that text flows around, with its margins.
#[derive(Clone)]
pub struct Float {
    pub boxed: Rc<Boxed>,
    pub side: Side,
    /// From that side of the text.
    pub inset: f32,
    /// From the top of the text.
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

impl Float {
    pub fn bottom(&self) -> f32 {
        self.top + self.height
    }
}

/// How much floats take of a band of the text on the left and on the right.
pub fn taken(floats: &[Float], top: f32, bottom: f32) -> (f32, f32) {
    let bottom = bottom.max(top + 2. * EPSILON);
    let near = floats
        .iter()
        .filter(|float| float.top < bottom - EPSILON && float.bottom() > top + EPSILON);
    near.fold((0f32, 0f32), |(left, right), float| {
        let reach = float.inset + float.width;
        match float.side {
            Side::Left => (left.max(reach), right),
            Side::Right => (left, right.max(reach)),
        }
    })
}

/// The next place below `top` where there is more room.
pub fn clear(floats: &[Float], top: f32) -> Option<f32> {
    let bottoms = floats.iter().map(Float::bottom);
    let below = bottoms.filter(|bottom| *bottom > top + EPSILON);
    below.min_by(f32::total_cmp)
}

/// Add a box as high up as it fits, but not above `top` or those before it.
/// Those that are wider than the text get a place of their own.
pub fn add(floats: &mut Vec<Float>, inline: &Inline, side: Side, top: f32, max_width: f32) {
    let (width, height) = inline.size();
    let mut top = floats.last().map_or(top, |last| top.max(last.top));
    let (left, right) = loop {
        let (left, right) = taken(floats, top, top + height);
        let fits = !max_width.is_finite() || left + right + width <= max_width + EPSILON;
        match clear(floats, top) {
            Some(next) if !fits && left + right > 0. => top = next,
            _ => break (left, right),
        }
    };
    floats.push(Float {
        boxed: inline.boxed.clone(),
        side,
        inset: match side {
            Side::Left => left,
            Side::Right => right,
        },
        top,
        width,
        height,
    });
}
