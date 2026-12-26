//! The resolved document handed over by `src/serialize.ts` as JSON.
//!
//! Props are looked up leniently: a prop of the wrong type is ignored, as it is
//! in the builder API, instead of failing the whole render.
use std::fmt::Write;
use std::rc::Rc;

use serde_json::{Map, Value};
use skia_safe::Color4f;

use crate::engine::{
    css::color::{self, parse_float},
    paint::gradient::Gradient,
    Result,
};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Column,
    Row,
    Grid,
    Text,
    Photo,
    Path,
    Table,
    TableRow,
    TableCell,
    List,
    ListItem,
    ClipGroup,
}

impl Kind {
    fn parse(name: &str) -> Result<Self> {
        Ok(match name {
            "column" => Self::Column,
            "row" => Self::Row,
            "grid" => Self::Grid,
            "text" => Self::Text,
            "photo" => Self::Photo,
            "path" => Self::Path,
            "table" => Self::Table,
            "table-row" => Self::TableRow,
            "table-cell" => Self::TableCell,
            "list" => Self::List,
            "list-item" => Self::ListItem,
            "clip-group" => Self::ClipGroup,
            other => return Err(format!("Unknown node type {other:?}.")),
        })
    }

    /// Indivisible when choosing page breaks.
    pub fn is_leaf(self) -> bool {
        matches!(self, Self::Text | Self::Photo | Self::Path)
    }

    /// Sized by its content instead of by child boxes.
    pub fn is_measured(self) -> bool {
        matches!(self, Self::Text | Self::Grid)
    }
}

pub struct Props(Map<String, Value>);

impl Props {
    fn new(value: Option<Value>) -> Self {
        Self(match value {
            Some(Value::Object(map)) => map,
            _ => Map::new(),
        })
    }

    pub fn get(&self, key: &str) -> Option<&Value> {
        self.0.get(key).filter(|v| !v.is_null())
    }

    pub fn num(&self, key: &str) -> Option<f32> {
        self.get(key).and_then(number)
    }

    pub fn str(&self, key: &str) -> Option<&str> {
        self.get(key)?.as_str()
    }

    pub fn flag(&self, key: &str) -> bool {
        self.get(key).and_then(Value::as_bool).unwrap_or(false)
    }

    pub fn list(&self, key: &str) -> &[Value] {
        self.get(key).and_then(Value::as_array).map_or(&[], |v| v)
    }

    pub fn nums(&self, key: &str) -> Vec<f32> {
        self.list(key).iter().filter_map(number).collect()
    }
}

pub fn number(value: &Value) -> Option<f32> {
    match value {
        Value::Number(n) => n.as_f64().map(|n| n as f32),
        Value::String(s) => parse_float(s),
        _ => None,
    }
}

#[derive(Clone)]
pub struct Shadow {
    pub offset: (f32, f32),
    pub blur: f32,
    pub color: Option<Color4f>,
}

fn shadows(values: &[Value]) -> Vec<Shadow> {
    values
        .iter()
        .filter(|value| value.is_object())
        .map(|value| {
            let part = |key| value.get(key).and_then(number).unwrap_or(0.);
            Shadow {
                offset: (part("offsetX"), part("offsetY")),
                blur: part("blurRadius"),
                color: value.get("color").and_then(Value::as_str).map(color::parse),
            }
        })
        .collect()
}

#[derive(Clone)]
pub enum Fill {
    Solid(Color4f),
    Gradients(Vec<Gradient>),
}

/// Letter spacing, in pixels or relative to the font size.
#[derive(Clone, Copy)]
pub enum Tracking {
    Px(f32),
    Em(f32),
}

impl Tracking {
    fn new(value: Option<&Value>) -> Self {
        let amount = value.and_then(number).unwrap_or(0.);
        match value.and_then(Value::as_str) {
            Some(text) if text.trim_end().ends_with("em") => Self::Em(amount),
            _ => Self::Px(amount),
        }
    }
}

/// Everything that affects shaping. `key` identifies it in the caches.
#[derive(Clone)]
pub struct FontSpec {
    pub families: Vec<String>,
    pub size: f32,
    pub weight: f32,
    /// 0 upright, 1 italic, 2 oblique.
    pub slant: u32,
    pub tracking: Tracking,
    pub word_spacing: f32,
    /// Horizontal scale of the glyphs. Spacing is not scaled.
    pub scale: f32,
    /// Variable font axes besides the weight, which these can override.
    pub axes: Vec<([u8; 4], f32)>,
    pub key: String,
}

impl FontSpec {
    pub fn new(families: Vec<String>, size: f32) -> Self {
        let spec = Self {
            families,
            size,
            weight: 400.,
            slant: 0,
            tracking: Tracking::Px(0.),
            word_spacing: 0.,
            scale: 1.,
            axes: Vec::new(),
            key: String::new(),
        };
        spec.with(|_| {})
    }

    /// A changed copy, with the key to match.
    pub fn with(&self, change: impl FnOnce(&mut Self)) -> Self {
        let mut spec = self.clone();
        change(&mut spec);
        spec.key = spec.families.join("\u{2}");
        // As bits, because writing floats in decimal is slow.
        let numbers = [
            spec.size,
            spec.weight,
            spec.slant as f32,
            spec.letter_spacing(),
            spec.word_spacing,
            spec.scale,
        ];
        let mut add = |bits: u32| write!(spec.key, "\u{1}{bits:x}").unwrap();
        numbers.iter().for_each(|n| add(n.to_bits()));
        for (tag, value) in &spec.axes {
            add(u32::from_be_bytes(*tag));
            add(value.to_bits());
        }
        spec
    }

    pub fn letter_spacing(&self) -> f32 {
        match self.tracking {
            Tracking::Px(pixels) => pixels,
            Tracking::Em(ratio) => ratio * self.size,
        }
    }
}

/// A usable horizontal scale: glyphs cannot be flat or mirrored.
fn text_scale(props: &Props, key: &str) -> Option<f32> {
    props.num(key).map(|scale| scale.max(0.01))
}

fn axes(value: Option<&Value>) -> Vec<([u8; 4], f32)> {
    let axes = value.and_then(Value::as_object).into_iter().flatten();
    axes.filter_map(|(tag, value)| Some((tag.as_bytes().try_into().ok()?, number(value)?)))
        .collect()
}

/// Resolved styling of one run of text.
#[derive(Clone)]
pub struct Style {
    /// Index into the document's style table, or -1 for the text node itself.
    pub id: i32,
    pub font: FontSpec,
    pub fill: Fill,
    pub shadows: Vec<Shadow>,
    pub stroke: Option<(Color4f, f32)>,
    pub offset_y: f32,
    pub rtl: Option<bool>,
    pub underline: Option<Color4f>,
    pub overline: Option<Color4f>,
    pub line_through: Option<Color4f>,
    pub highlight: Option<Color4f>,
}

/// Mirrors `DEFAULT_TEXT_PROPS.size`; only used when a span has no size at all.
const DEFAULT_SIZE: f32 = 11.;
const BLACK: Color4f = Color4f::new(0., 0., 0., 1.);

fn weight(value: Option<&Value>) -> f32 {
    match value {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(400.) as f32,
        Some(Value::String(name)) => match name.as_str() {
            "bold" | "bolder" => 700.,
            "lighter" => 300.,
            other => parse_float(other).unwrap_or(400.),
        },
        _ => 400.,
    }
}

impl Style {
    fn new(id: i32, props: &Props) -> Self {
        let fill = match props.get("color") {
            Some(Value::String(value)) => Fill::Solid(color::parse(value)),
            Some(Value::Array(list)) => {
                Fill::Gradients(list.iter().filter_map(Gradient::parse).collect())
            }
            _ => Fill::Solid(BLACK),
        };
        // An unset decoration colour is the text's own, or black for gradients.
        let own = match &fill {
            Fill::Solid(color) => *color,
            Fill::Gradients(_) => BLACK,
        };
        let decoration = |on: &str, colour: &str| {
            let on = props.get(on)?.as_f64()? != 0.;
            on.then(|| props.str(colour).map_or(own, color::parse))
        };
        let families = props.list("font").iter();
        let families = families.filter_map(|f| f.as_str().map(Into::into));
        let size = props.num("size").unwrap_or(DEFAULT_SIZE);
        let font = FontSpec::new(families.collect(), size).with(|font| {
            font.weight = weight(props.get("weight"));
            font.slant = match props.str("style") {
                Some("italic") => 1,
                Some("oblique") => 2,
                _ => 0,
            };
            font.tracking = Tracking::new(props.get("letterSpacing"));
            font.word_spacing = props.num("wordSpacing").unwrap_or(0.);
            font.scale = text_scale(props, "textScale").unwrap_or(1.);
            font.axes = axes(props.get("fontVariations"));
        });
        Self {
            id,
            font,
            shadows: shadows(props.list("dropShadows")),
            stroke: props
                .str("strokeColor")
                .map(color::parse)
                .zip(props.num("strokeWidth").filter(|w| *w != 0.)),
            offset_y: props.num("offsetY").unwrap_or(0.),
            rtl: props.str("textDir").map(|dir| dir == "rtl"),
            underline: decoration("underline", "underlineColor"),
            overline: decoration("overline", "overlineColor"),
            line_through: decoration("lineThrough", "lineThroughColor"),
            highlight: props.str("highlightColor").map(color::parse),
            fill,
        }
    }

    /// The same style in another font size or scale, for autofit.
    pub fn resized(&self, size: f32, scale: f32) -> Self {
        Self {
            font: self
                .font
                .with(|font| (font.size, font.scale) = (size, scale)),
            ..self.clone()
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum TextAlign {
    Left,
    Right,
    Center,
    Justify,
    Unset,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Direction {
    Ltr,
    Rtl,
    Auto,
}

/// Font sizes autofit may choose from. Without a bound the engine has its own.
#[derive(Clone, Copy)]
pub struct Autofit {
    pub min: Option<f32>,
    pub max: Option<f32>,
    /// How far to condense text before making it smaller.
    pub min_scale: Option<f32>,
}

impl Autofit {
    fn new(props: &Props) -> Option<Self> {
        let bound = |key| props.num(key).map(|size| size.max(1.));
        let (min, max) = (bound("minSize"), bound("maxSize"));
        props.flag("autofit").then_some(Self {
            min,
            // As in CSS `clamp()`, the minimum wins over a smaller maximum.
            max: max.map(|max| max.max(min.unwrap_or(max))),
            min_scale: text_scale(props, "minTextScale"),
        })
    }

    pub fn clamp(&self, size: f32) -> f32 {
        let size = self.max.map_or(size, |max| size.min(max));
        self.min.map_or(size, |min| size.max(min))
    }
}

/// Paragraph-level settings of a text node.
pub struct TextOptions {
    pub nowrap: bool,
    pub max_lines: Option<usize>,
    pub knuth_plass: bool,
    pub balance: bool,
    pub ellipsis: bool,
    /// A multiple of the font size; `None` uses the font's own line height.
    pub line_height: Option<f32>,
    pub indent: f32,
    pub hanging_indent: f32,
    pub tab_stops: Vec<f32>,
    pub tab_leader: String,
    pub align: TextAlign,
    pub direction: Direction,
    pub autofit: Option<Autofit>,
    /// Space between paragraphs, in pixels.
    pub paragraph_spacing: f32,
    pub orientation: i32,
    /// Offset text by the node's padding (the default for text nodes).
    pub inset: bool,
}

impl TextOptions {
    fn new(props: &Props) -> Self {
        Self {
            nowrap: props.flag("nowrap"),
            max_lines: props.num("maxLines").map(|n| n.max(0.) as usize),
            knuth_plass: props.str("lineBreak") == Some("knuth-plass"),
            balance: props.str("textWrap") == Some("balance"),
            ellipsis: props.str("textOverflow") == Some("ellipsis"),
            line_height: props.num("lineHeight"),
            indent: props.num("indentSize").unwrap_or(0.),
            hanging_indent: props.num("hangingIndentSize").unwrap_or(0.),
            tab_stops: props.nums("tabStops"),
            tab_leader: props.str("tabLeader").unwrap_or("").into(),
            align: match props.str("align") {
                Some("left") => TextAlign::Left,
                Some("right") => TextAlign::Right,
                Some("center") => TextAlign::Center,
                Some("justify") => TextAlign::Justify,
                _ => TextAlign::Unset,
            },
            direction: match props.str("baseDir") {
                Some("rtl") => Direction::Rtl,
                Some("auto") => Direction::Auto,
                _ => Direction::Ltr,
            },
            autofit: Autofit::new(props),
            paragraph_spacing: props.num("paragraphSpacing").unwrap_or(0.),
            orientation: props.num("orientation").unwrap_or(0.) as i32,
            inset: props.str("boxSizing") == Some("content-box"),
        }
    }

    pub fn line_indent(&self, index: usize) -> f32 {
        if index == 0 {
            self.indent
        } else {
            self.hanging_indent
        }
    }
}

pub struct Span {
    /// `None` is a bare string, styled by the text node.
    pub style: Option<Rc<Style>>,
    pub text: String,
}

pub struct Text {
    pub style: Rc<Style>,
    pub options: TextOptions,
    pub spans: Vec<Span>,
    pub clip_image: Option<Box<Node>>,
}

pub enum Background {
    Color(Color4f),
    Gradient(Gradient),
    Photo(Node),
}

pub struct Node {
    /// Lets `src/render/render.ts` match metadata to its own nodes.
    pub id: u32,
    pub kind: Kind,
    pub props: Props,
    pub children: Vec<Rc<Node>>,
    pub text: Option<Text>,
    pub background: Option<Vec<Background>>,
    pub shadows: Vec<Shadow>,
}

pub fn parse(json: &str) -> Result<Rc<Node>> {
    let mut document: Value =
        serde_json::from_str(json).map_err(|error| format!("Invalid document: {error}"))?;
    let styles: Vec<Rc<Style>> = match document["styles"].take() {
        Value::Array(list) => list
            .into_iter()
            .enumerate()
            .map(|(id, props)| Rc::new(Style::new(id as i32, &Props::new(Some(props)))))
            .collect(),
        _ => Vec::new(),
    };
    Ok(Rc::new(node(document["root"].take(), &styles)?))
}

fn node(value: Value, styles: &[Rc<Style>]) -> Result<Node> {
    let Value::Object(mut value) = value else {
        return Err("Invalid document: a node must be an object.".into());
    };
    let kind = Kind::parse(value.get("type").and_then(Value::as_str).unwrap_or(""))?;
    let mut props = Props::new(value.remove("props"));
    let children = match value.remove("children") {
        Some(Value::Array(list)) => list,
        _ => Vec::new(),
    };

    let background = match props.0.remove("background") {
        Some(Value::Array(list)) => Some(
            list.into_iter()
                .filter_map(|item| match &item {
                    Value::String(value) => Some(Ok(Background::Color(color::parse(value)))),
                    Value::Object(map) if map.get("type")?.as_str()? == "photo" => {
                        Some(node(item, styles).map(Background::Photo))
                    }
                    _ => Gradient::parse(&item).map(|g| Ok(Background::Gradient(g))),
                })
                .collect::<Result<_>>()?,
        ),
        _ => None,
    };

    let mut text = None;
    let mut nodes = Vec::new();
    if kind == Kind::Text {
        let clip_image = match props.0.remove("clipImage") {
            Some(image @ Value::Object(_)) => Some(Box::new(node(image, styles)?)),
            _ => None,
        };
        text = Some(Text {
            style: Rc::new(Style::new(-1, &props)),
            options: TextOptions::new(&props),
            spans: children
                .into_iter()
                .filter_map(|c| span(c, styles))
                .collect(),
            clip_image,
        });
    } else {
        for child in children {
            nodes.push(Rc::new(node(child, styles)?));
        }
    }

    Ok(Node {
        id: value.get("id").and_then(Value::as_u64).unwrap_or(0) as u32,
        kind,
        shadows: shadows(props.list("shadows")),
        props,
        children: nodes,
        text,
        background,
    })
}

/// A bare string, or `[style, string]`.
fn span(value: Value, styles: &[Rc<Style>]) -> Option<Span> {
    match value {
        Value::String(text) => Some(Span { style: None, text }),
        Value::Array(mut pair) if pair.len() == 2 => {
            let Some(Value::String(text)) = pair.pop() else {
                return None;
            };
            let style = styles.get(pair[0].as_u64()? as usize)?.clone();
            Some(Span {
                style: Some(style),
                text,
            })
        }
        _ => None,
    }
}
