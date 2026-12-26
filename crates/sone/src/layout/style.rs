//! Layout props to Taffy styles, keeping the defaults Sone has always had
//! (Yoga's): columns, no shrinking, and no automatic minimum size.
use serde_json::Value;
use taffy::{
    AlignContent, AlignItems, BoxSizing, Dimension, Direction, Display, FlexDirection, FlexWrap,
    LengthPercentage, LengthPercentageAuto, Overflow, Point, Position, Rect, Size, Style,
};

use crate::{css::length::Length, doc::Props};

#[derive(Clone, Copy)]
enum Extent {
    Length(Length),
    Auto,
}

fn length(value: &Value) -> Option<Extent> {
    match value {
        Value::Number(n) => Some(Extent::Length(Length::px(n.as_f64()? as f32))),
        Value::String(s) if s == "auto" => Some(Extent::Auto),
        // `doc.rs` has turned down what is not a length.
        Value::String(s) => Length::read(s).map(Extent::Length),
        _ => None,
    }
}

macro_rules! from_size {
    ($($kind:ident: $auto:expr),*) => {$(
        impl From<Extent> for $kind {
            fn from(value: Extent) -> Self {
                match value {
                    Extent::Length(Length { px, percent: 0. }) => Self::length(px),
                    Extent::Length(Length { px: 0., percent }) => Self::percent(percent),
                    Extent::Length(mixed) => Self::calc(mixed.handle()),
                    Extent::Auto => $auto,
                }
            }
        }
    )*};
}
from_size!(
    LengthPercentageAuto: Self::auto(),
    LengthPercentage: Self::length(0.),
    Dimension: Self::auto()
);

pub fn percentage(length: Length) -> LengthPercentage {
    Extent::Length(length).into()
}

fn get<T: From<Extent>>(props: &Props, key: &str) -> Option<T> {
    props.get(key).and_then(length).map(T::from)
}

/// Resolve the longhands of a box side. The most specific one wins.
fn sides<T: From<Extent> + Copy>(props: &Props, names: [&str; 9], rtl: bool, unset: T) -> Rect<T> {
    let [all, inline, block, top, right, bottom, left, start, end] = names;
    let pick = |keys: &[&str]| keys.iter().find_map(|key| get(props, key)).unwrap_or(unset);
    let (at_left, at_right) = if rtl { (end, start) } else { (start, end) };
    Rect {
        left: pick(&[at_left, left, inline, all]),
        right: pick(&[at_right, right, inline, all]),
        top: pick(&[top, block, all]),
        bottom: pick(&[bottom, block, all]),
    }
}

fn content(value: &str) -> Option<AlignContent> {
    Some(match value {
        "flex-start" => AlignContent::FLEX_START,
        "flex-end" => AlignContent::FLEX_END,
        "start" => AlignContent::START,
        "end" => AlignContent::END,
        "center" => AlignContent::CENTER,
        "stretch" => AlignContent::STRETCH,
        "space-between" => AlignContent::SPACE_BETWEEN,
        "space-around" => AlignContent::SPACE_AROUND,
        "space-evenly" => AlignContent::SPACE_EVENLY,
        _ => return None,
    })
}

pub fn items(value: &str) -> Option<AlignItems> {
    Some(match value {
        "flex-start" => AlignItems::FLEX_START,
        "flex-end" => AlignItems::FLEX_END,
        "start" => AlignItems::START,
        "end" => AlignItems::END,
        "center" => AlignItems::CENTER,
        "stretch" => AlignItems::STRETCH,
        "baseline" => AlignItems::BASELINE,
        _ => return None,
    })
}

/// A side without a line has no width, as in CSS.
fn borders(props: &Props, rtl: bool) -> Rect<LengthPercentage> {
    let zero = LengthPercentage::length(0.);
    let mut border = sides(
        props,
        [
            "borderWidth",
            "borderInlineWidth",
            "borderBlockWidth",
            "borderTopWidth",
            "borderRightWidth",
            "borderBottomWidth",
            "borderLeftWidth",
            "borderStartWidth",
            "borderEndWidth",
        ],
        rtl,
        zero,
    );
    let hidden = |key| {
        let style = props.str(key).or_else(|| props.str("borderStyle"));
        matches!(style, Some("none" | "hidden"))
    };
    for (key, side) in [
        ("borderTopStyle", &mut border.top),
        ("borderRightStyle", &mut border.right),
        ("borderBottomStyle", &mut border.bottom),
        ("borderLeftStyle", &mut border.left),
    ] {
        if hidden(key) {
            *side = zero;
        }
    }
    border
}

/// `inherited` is the direction of the parent.
pub fn style(props: &Props, inherited: Direction) -> Style {
    let direction = match props.str("direction") {
        Some("rtl") => Direction::Rtl,
        Some("ltr") => Direction::Ltr,
        _ => inherited,
    };
    let rtl = direction == Direction::Rtl;
    let flex = props.num("flex").filter(|n| n.is_finite());
    let grows = flex.filter(|n| *n > 0.);
    let zero = LengthPercentage::length(0.);
    let gap = |key| {
        get(props, key)
            .or_else(|| get(props, "gap"))
            .unwrap_or(zero)
    };
    let overflow = match props.str("overflow") {
        Some("hidden") => Overflow::Hidden,
        Some("scroll") => Overflow::Scroll,
        _ => Overflow::Visible,
    };
    // An automatic minimum would stop text shrinking below its longest word.
    let min = |key| get(props, key).unwrap_or(LengthPercentageAuto::length(0.));

    Style {
        display: match props.str("display") {
            Some("none") => Display::None,
            _ => Display::Flex,
        },
        direction,
        box_sizing: match props.str("boxSizing") {
            Some("content-box") => BoxSizing::ContentBox,
            _ => BoxSizing::BorderBox,
        },
        position: match props.str("position") {
            Some("absolute") => Position::Absolute,
            Some("static") => Position::Static,
            _ => Position::Relative,
        },
        overflow: Point {
            x: overflow,
            y: overflow,
        },
        inset: sides(
            props,
            [
                "inset",
                "insetInline",
                "insetBlock",
                "top",
                "right",
                "bottom",
                "left",
                "start",
                "end",
            ],
            rtl,
            LengthPercentageAuto::auto(),
        ),
        size: Size {
            width: get(props, "width").unwrap_or(Dimension::auto()),
            height: get(props, "height").unwrap_or(Dimension::auto()),
        },
        min_size: Size {
            width: min("minWidth"),
            height: min("minHeight"),
        },
        max_size: Size {
            width: get(props, "maxWidth").unwrap_or(LengthPercentageAuto::auto()),
            height: get(props, "maxHeight").unwrap_or(LengthPercentageAuto::auto()),
        },
        aspect_ratio: props.num("aspectRatio").filter(|n| *n > 0.),
        margin: sides(
            props,
            [
                "margin",
                "marginInline",
                "marginBlock",
                "marginTop",
                "marginRight",
                "marginBottom",
                "marginLeft",
                "marginStart",
                "marginEnd",
            ],
            rtl,
            LengthPercentageAuto::length(0.),
        ),
        padding: sides(
            props,
            [
                "padding",
                "paddingInline",
                "paddingBlock",
                "paddingTop",
                "paddingRight",
                "paddingBottom",
                "paddingLeft",
                "paddingStart",
                "paddingEnd",
            ],
            rtl,
            zero,
        ),
        border: borders(props, rtl),
        align_items: props
            .str("alignItems")
            .and_then(items)
            .unwrap_or(AlignItems::STRETCH),
        align_self: props.str("alignSelf").and_then(items),
        align_content: props
            .str("alignContent")
            .and_then(content)
            .unwrap_or(AlignContent::FLEX_START),
        justify_content: props
            .str("justifyContent")
            .and_then(content)
            .unwrap_or(AlignContent::FLEX_START),
        gap: Size {
            width: gap("columnGap"),
            height: gap("rowGap"),
        },
        flex_direction: match props.str("flexDirection") {
            Some("row") => FlexDirection::Row,
            Some("row-reverse") => FlexDirection::RowReverse,
            Some("column-reverse") => FlexDirection::ColumnReverse,
            _ => FlexDirection::Column,
        },
        flex_wrap: match props.str("flexWrap") {
            Some("wrap") => FlexWrap::Wrap,
            Some("wrap-reverse") => FlexWrap::WrapReverse,
            _ => FlexWrap::NoWrap,
        },
        flex_basis: get(props, "flexBasis").unwrap_or(match grows {
            Some(_) => Dimension::length(0.),
            None => Dimension::auto(),
        }),
        flex_grow: props.num("flexGrow").or(grows).unwrap_or(0.),
        flex_shrink: props
            .num("flexShrink")
            .or(flex.filter(|n| *n < 0.).map(|n| -n))
            .unwrap_or(0.),
        ..Style::default()
    }
}
