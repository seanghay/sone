//! Layout props to Taffy styles, keeping the defaults Sone has always had
//! (Yoga's): columns, no shrinking, and no automatic minimum size.
use serde_json::Value;
use taffy::{
    AlignContent, AlignItems, BoxSizing, Dimension, Direction, Display, FlexDirection, FlexWrap,
    LengthPercentage, LengthPercentageAuto, Overflow, Point, Position, Rect, Size, Style,
};

use crate::engine::{css::color::parse_float, doc::Props};

#[derive(Clone, Copy)]
enum Length {
    Points(f32),
    Percent(f32),
    Auto,
}

fn length(value: &Value) -> Option<Length> {
    match value {
        Value::Number(n) => Some(Length::Points(n.as_f64()? as f32)),
        Value::String(s) if s == "auto" => Some(Length::Auto),
        Value::String(s) if s.ends_with('%') => parse_float(s).map(|n| Length::Percent(n / 100.)),
        Value::String(s) => parse_float(s).map(Length::Points),
        _ => None,
    }
}

impl From<Length> for LengthPercentageAuto {
    fn from(value: Length) -> Self {
        match value {
            Length::Points(n) => Self::length(n),
            Length::Percent(n) => Self::percent(n),
            Length::Auto => Self::auto(),
        }
    }
}

impl From<Length> for LengthPercentage {
    fn from(value: Length) -> Self {
        match value {
            Length::Points(n) => Self::length(n),
            Length::Percent(n) => Self::percent(n),
            Length::Auto => Self::length(0.),
        }
    }
}

impl From<Length> for Dimension {
    fn from(value: Length) -> Self {
        match value {
            Length::Points(n) => Self::length(n),
            Length::Percent(n) => Self::percent(n),
            Length::Auto => Self::auto(),
        }
    }
}

fn get<T: From<Length>>(props: &Props, key: &str) -> Option<T> {
    props.get(key).and_then(length).map(T::from)
}

/// Resolve the longhands of a box side. The most specific one wins.
fn sides<T: From<Length> + Copy>(props: &Props, names: [&str; 9], rtl: bool, unset: T) -> Rect<T> {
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
        "center" => AlignContent::CENTER,
        "stretch" => AlignContent::STRETCH,
        "space-between" => AlignContent::SPACE_BETWEEN,
        "space-around" => AlignContent::SPACE_AROUND,
        "space-evenly" => AlignContent::SPACE_EVENLY,
        _ => return None,
    })
}

fn items(value: &str) -> Option<AlignItems> {
    Some(match value {
        "flex-start" => AlignItems::FLEX_START,
        "flex-end" => AlignItems::FLEX_END,
        "center" => AlignItems::CENTER,
        "stretch" => AlignItems::STRETCH,
        "baseline" => AlignItems::BASELINE,
        _ => return None,
    })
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
        border: sides(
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
        ),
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
