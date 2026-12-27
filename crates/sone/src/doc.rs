//! The resolved document handed over by `src/serialize.ts` as JSON.
//!
//! Props are looked up leniently: a prop of the wrong type is ignored, as it is
//! in the builder API, instead of failing the whole render.
use std::fmt::Write;
use std::rc::Rc;

use serde_json::{Map, Value};
use skia_safe::Color4f;

use crate::{
    css::{
        clip::Clip,
        color::{self, parse_float},
        length::Length,
        link::Link,
        shadow::Shadow,
    },
    error::Result,
    paint::{
        border::{Line, Look},
        effect::{self, Effects},
        gradient::Gradient,
        layer::{Image, Layer, Noise},
    },
    text::breaks::{Rules, Strictness, Words},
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
    pub fn new(value: Option<Value>) -> Self {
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

    pub fn color(&self, key: &str) -> Result<Option<Color4f>> {
        self.str(key).map(color::parse).transpose()
    }

    pub fn length(&self, key: &str) -> Option<Length> {
        match self.get(key)? {
            Value::String(text) => Length::read(text),
            value => number(value).map(Length::px),
        }
    }

    /// Turn down what would otherwise be ignored later on.
    fn check(&self) -> Result<()> {
        for (key, value) in &self.0 {
            let one = std::slice::from_ref(value);
            let values = value.as_array().map_or(one, Vec::as_slice);
            for text in values.iter().filter_map(Value::as_str) {
                let key = key.as_str();
                let valid = if LENGTHS.contains(&key) {
                    text == "auto" || Length::read(text).is_some()
                } else if LINES.contains(&key) && text == "auto" {
                    true
                } else if PIXELS.contains(&key) || LINES.contains(&key) {
                    Length::read(text).is_some_and(|length| length.percent == 0.)
                } else if key == "letterSpacing" {
                    Tracking::parse(text).is_some()
                } else {
                    if key == "stroke" {
                        color::parse(text)?;
                    }
                    true
                };
                if !valid {
                    return Err(format!("Invalid {key} {text:?}."));
                }
            }
        }
        Ok(())
    }
}

/// Props that take a length, a percentage or `auto`.
const LENGTHS: &[&str] = &[
    "baseline",
    "borderBlockWidth",
    "borderBottomWidth",
    "borderEndWidth",
    "borderInlineWidth",
    "borderLeftWidth",
    "borderRightWidth",
    "borderStartWidth",
    "borderTopWidth",
    "borderWidth",
    "bottom",
    "columnGap",
    "end",
    "flexBasis",
    "gap",
    "height",
    "inset",
    "insetBlock",
    "insetInline",
    "left",
    "margin",
    "marginBlock",
    "marginBottom",
    "marginEnd",
    "marginInline",
    "marginLeft",
    "marginRight",
    "marginStart",
    "marginTop",
    "maxHeight",
    "maxWidth",
    "minHeight",
    "minWidth",
    "padding",
    "paddingBlock",
    "paddingBottom",
    "paddingEnd",
    "paddingInline",
    "paddingLeft",
    "paddingRight",
    "paddingStart",
    "paddingTop",
    "right",
    "rowGap",
    "start",
    "top",
    "translateX",
    "translateY",
    "width",
];

/// Props that take a length but no percentage.
const PIXELS: &[&str] = &[
    "cornerRadius",
    "hangingIndentSize",
    "indentSize",
    "lineHeight",
    "maxSize",
    "minSize",
    "offsetY",
    "outlineOffset",
    "outlineWidth",
    "paragraphSpacing",
    "roundCorners",
    "strokeDashArray",
    "strokeDashOffset",
    "strokeWidth",
    "tabStops",
    "underlineOffset",
    "wordSpacing",
];

/// Lines along text: how thick they are, or `auto`.
const LINES: &[&str] = &["lineThrough", "overline", "underline"];

pub fn number(value: &Value) -> Option<f32> {
    match value {
        Value::Number(n) => n.as_f64().map(|n| n as f32),
        Value::String(s) => Length::read(s)
            .filter(|length| length.percent == 0.)
            .map(|length| length.px)
            .or_else(|| parse_float(s)),
        _ => None,
    }
}

fn shadows(values: &[Value]) -> Result<Vec<Shadow>> {
    let lists: Vec<_> = values.iter().map(Shadow::parse).collect::<Result<_>>()?;
    Ok(lists.into_iter().flatten().collect())
}

#[derive(Clone, PartialEq)]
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
    fn parse(text: &str) -> Option<Self> {
        let length = Length::read(text).filter(|length| length.percent == 0.);
        length.map(|length| Self::Px(length.px)).or_else(|| {
            let ratio = text.trim().strip_suffix("em")?.parse::<f32>().ok()?;
            ratio.is_finite().then_some(Self::Em(ratio))
        })
    }

    fn new(value: Option<&Value>) -> Self {
        match value {
            Some(Value::String(text)) => Self::parse(text),
            value => value.and_then(number).map(Self::Px),
        }
        .unwrap_or(Self::Px(0.))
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
    /// OpenType features, such as `tnum`.
    pub features: Vec<([u8; 4], i32)>,
    /// For lines from top to bottom, in which some letters are upright.
    pub vertical: bool,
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
            features: Vec::new(),
            vertical: false,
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
        if !spec.features.is_empty() {
            // Apart from the axes, which are written in the same way.
            spec.key.push('\u{3}');
        }
        if spec.vertical {
            spec.key.push('\u{4}');
        }
        for (tag, value) in &spec.features {
            let tag = u32::from_be_bytes(*tag);
            write!(spec.key, "\u{1}{tag:x}\u{1}{value:x}").unwrap();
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

fn features(value: Option<&Value>) -> Result<Vec<([u8; 4], i32)>> {
    let features = value.and_then(Value::as_object).into_iter().flatten();
    let feature = |(tag, value): (&String, &Value)| {
        let value = match value {
            Value::Bool(on) => Some(*on as i32),
            value => number(value).map(|n| n as i32),
        };
        let tag: Option<[u8; 4]> = tag.as_bytes().try_into().ok();
        let plain = |tag: &[u8; 4]| tag.iter().all(|b| (b' '..=b'~').contains(b));
        tag.filter(plain).zip(value)
    };
    features
        .map(|(tag, value)| {
            feature((tag, value)).ok_or_else(|| format!("Invalid font feature {tag:?}: {value}."))
        })
        .collect()
}

/// A line along text.
#[derive(Clone, PartialEq)]
pub struct Decoration {
    pub color: Color4f,
    pub look: Stroke,
    /// `None` depends on the font size.
    pub thickness: Option<f32>,
    /// From the baseline to the top of an underline.
    pub offset: Option<f32>,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Stroke {
    Line(Line),
    Wavy,
}

impl Decoration {
    fn new(props: &Props, name: &str, own: Color4f) -> Result<Option<Self>> {
        let thickness = match props.get(name) {
            None => return Ok(None),
            Some(Value::String(text)) if text == "auto" => None,
            _ => match props.num(name) {
                Some(width) if width > 0. => Some(width),
                _ => return Ok(None),
            },
        };
        let look = match props.str(&format!("{name}Style")) {
            None => Stroke::Line(Line::Solid),
            Some("wavy") => Stroke::Wavy,
            Some(text) => match Line::parse(text) {
                Some(Line::None) => return Ok(None),
                Some(line) => Stroke::Line(line),
                None => return Err(format!("Invalid {name}Style {text:?}.")),
            },
        };
        Ok(Some(Self {
            // Unset, it is the text's own, or black for gradients.
            color: props.color(&format!("{name}Color"))?.unwrap_or(own),
            look,
            thickness,
            offset: props.num(&format!("{name}Offset")),
        }))
    }
}

/// Small letters above or below the others.
#[derive(Clone, Copy, PartialEq)]
pub enum Script {
    Super,
    Sub,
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
    pub underline: Option<Decoration>,
    pub overline: Option<Decoration>,
    pub line_through: Option<Decoration>,
    pub highlight: Option<Color4f>,
    pub script: Option<Script>,
    pub link: Option<Link>,
    /// Whether no line ends in it.
    pub nowrap: bool,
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
    fn new(id: i32, props: &Props) -> Result<Self> {
        let fill = match props.get("color") {
            Some(Value::String(value)) => Fill::Solid(color::parse(value)?),
            Some(Value::Array(list)) => {
                Fill::Gradients(list.iter().map(Gradient::parse).collect::<Result<_>>()?)
            }
            _ => Fill::Solid(BLACK),
        };
        let own = match &fill {
            Fill::Solid(color) => *color,
            Fill::Gradients(_) => BLACK,
        };
        let decoration = |name| Decoration::new(props, name, own);
        let features = features(props.get("fontFeatures"))?;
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
            font.features = features;
        });
        let mut shadows = shadows(props.list("dropShadows"))?;
        for shadow in &mut shadows {
            if shadow.inset || shadow.spread != 0. {
                return Err("Text shadows cannot be inset or have a spread.".into());
            }
            shadow.color.get_or_insert(own);
        }
        Ok(Self {
            id,
            font,
            shadows,
            stroke: props
                .color("strokeColor")?
                .zip(props.num("strokeWidth").filter(|w| *w != 0.)),
            offset_y: props.num("offsetY").unwrap_or(0.),
            // That of a text node is the direction of its paragraphs.
            rtl: match id {
                0.. => props.str("direction").map(|dir| dir == "rtl"),
                _ => None,
            },
            underline: decoration("underline")?,
            overline: decoration("overline")?,
            line_through: decoration("lineThrough")?,
            // The link of a text node is that of its whole box.
            link: match id {
                0.. => props.str("link").map(Link::parse).transpose()?,
                _ => None,
            },
            script: match props.str("script") {
                None | Some("normal") => None,
                Some("super") => Some(Script::Super),
                Some("sub") => Some(Script::Sub),
                Some(text) => return Err(format!("Invalid script {text:?}.")),
            },
            highlight: props.color("highlightColor")?,
            nowrap: props.str("textWrap") == Some("nowrap"),
            fill,
        })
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

#[derive(Clone, Copy, PartialEq, Default)]
pub enum TextAlign {
    Left,
    Right,
    Center,
    Justify,
    /// Where lines begin, which is on the right for Arabic.
    #[default]
    Start,
    End,
}

impl TextAlign {
    fn parse(name: &str) -> Option<Self> {
        Some(match name {
            "left" => Self::Left,
            "right" => Self::Right,
            "center" => Self::Center,
            "justify" => Self::Justify,
            "start" => Self::Start,
            "end" => Self::End,
            _ => return None,
        })
    }
}

/// What happens to a word that is longer than its line.
#[derive(Clone, Copy, PartialEq)]
pub enum Overflow {
    Divided,
    /// The same, and a box around it can be as narrow as a letter.
    Anywhere,
    /// It runs over the end.
    Visible,
}

/// How far apart tab stops are.
#[derive(Clone, Copy)]
pub enum Tab {
    Spaces(f32),
    Pixels(f32),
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

/// Lines from top to bottom, and the side the first one is at.
#[derive(Clone, Copy, PartialEq)]
pub enum Vertical {
    FromRight,
    FromLeft,
}

impl Vertical {
    fn new(props: &Props) -> Result<Option<Self>> {
        let vertical = match props.str("writingMode") {
            None | Some("horizontal-tb") => return Ok(None),
            Some("vertical-rl") => Self::FromRight,
            Some("vertical-lr") => Self::FromLeft,
            Some(text) => return Err(format!("Invalid writingMode {text:?}.")),
        };
        if props.num("orientation").is_some_and(|turn| turn != 0.) {
            return Err(
                "Text cannot have both .writingMode() and .orientation(): the first is for \
                 letters that stay upright, the second turns the whole text."
                    .into(),
            );
        }
        Ok(Some(vertical))
    }
}

/// How far apart lines are.
#[derive(Clone, Copy)]
pub enum LineHeight {
    /// This many times the font size.
    Times(f32),
    Pixels(f32),
}

impl LineHeight {
    fn new(value: Option<&Value>) -> Option<Self> {
        match value? {
            text @ Value::String(_) => number(text).map(Self::Pixels),
            value => number(value).map(Self::Times),
        }
    }
}

/// Where lines may end.
fn rules(props: &Props) -> Result<Rules> {
    let fail = |name: &str, text: &str| Err(format!("Invalid {name} {text:?}."));
    Ok(Rules {
        words: match props.str("wordBreak") {
            None | Some("normal") => Words::Normal,
            Some("break-all") => Words::BreakAll,
            Some("keep-all") => Words::KeepAll,
            Some(text) => return fail("wordBreak", text),
        },
        strictness: match props.str("lineBreak") {
            None | Some("auto") => Strictness::Auto,
            Some("loose") => Strictness::Loose,
            Some("normal") => Strictness::Normal,
            Some("strict") => Strictness::Strict,
            Some("anywhere") => Strictness::Anywhere,
            Some(text) => return fail("lineBreak", text),
        },
        unhyphenated: match props.str("hyphens") {
            None | Some("manual") => false,
            Some("none") => true,
            Some(text) => return fail("hyphens", text),
        },
        every_space: match props.str("whiteSpaceCollapse") {
            // What collapses has done so already.
            None | Some("preserve" | "collapse" | "preserve-breaks") => false,
            Some("break-spaces") => true,
            Some(text) => return fail("whiteSpaceCollapse", text),
        },
    })
}

fn align(props: &Props, name: &str) -> Result<Option<TextAlign>> {
    let Some(value) = props.str(name).filter(|value| *value != "auto") else {
        return Ok(None);
    };
    let align = TextAlign::parse(value);
    Ok(Some(
        align.ok_or_else(|| format!("Invalid {name} {value:?}."))?,
    ))
}

/// Where justified lines get wider.
#[derive(Clone, Copy, PartialEq)]
pub enum Spread {
    Words,
    Letters,
}

fn hangs(props: &Props) -> Result<bool> {
    if props.get("baseline").is_none() {
        return Ok(false);
    }
    let fail = |reason: &str| Err(format!(".baseline() {reason}."));
    if props.str("position") != Some("absolute") {
        return fail("needs .position(\"absolute\")");
    }
    let sides = ["top", "bottom", "inset", "insetBlock"];
    if sides.iter().any(|side| props.get(side).is_some()) {
        return fail("says where the text is, so leave out .top() and .bottom()");
    }
    let turned = props.num("orientation").is_some_and(|turn| turn != 0.);
    if turned || Vertical::new(props)?.is_some() {
        return fail("only works for text in horizontal lines");
    }
    Ok(true)
}

/// Paragraph-level settings of a text node.
pub struct TextOptions {
    pub nowrap: bool,
    pub max_lines: Option<usize>,
    pub knuth_plass: bool,
    pub balance: bool,
    pub ellipsis: bool,
    /// `None` uses the font's own line height.
    pub line_height: Option<LineHeight>,
    /// Where lines may end.
    pub rules: Rules,
    pub overflow: Overflow,
    /// What a line ends with after a soft hyphen, if not the hyphen of the font.
    pub hyphen: Option<String>,
    pub spread: Spread,
    /// Whether the text is placed by its first baseline instead of its top.
    pub hangs: bool,
    pub indent: f32,
    pub hanging_indent: f32,
    pub tab_stops: Vec<f32>,
    pub tab_leader: String,
    pub tab_size: Tab,
    pub align: TextAlign,
    /// For the last line of each paragraph, if it is not the same.
    pub align_last: Option<TextAlign>,
    pub direction: Direction,
    pub autofit: Option<Autofit>,
    /// Space between paragraphs, in pixels.
    pub paragraph_spacing: f32,
    pub orientation: i32,
    pub vertical: Option<Vertical>,
}

impl TextOptions {
    fn new(props: &Props) -> Result<Self> {
        let wrap = props.str("textWrap").unwrap_or("wrap");
        if !["wrap", "nowrap", "balance", "pretty"].contains(&wrap) {
            return Err(format!("Invalid textWrap {wrap:?}."));
        }
        Ok(Self {
            nowrap: wrap == "nowrap",
            max_lines: props.num("maxLines").map(|n| n.max(0.) as usize),
            knuth_plass: wrap == "pretty",
            balance: wrap == "balance",
            ellipsis: props.str("textOverflow") == Some("ellipsis"),
            line_height: LineHeight::new(props.get("lineHeight")),
            rules: rules(props)?,
            overflow: match props.str("overflowWrap") {
                None | Some("break-word") => Overflow::Divided,
                Some("anywhere") => Overflow::Anywhere,
                Some("normal") => Overflow::Visible,
                Some(text) => return Err(format!("Invalid overflowWrap {text:?}.")),
            },
            hyphen: props.str("hyphenateCharacter").map(Into::into),
            spread: match props.str("textJustify") {
                None | Some("inter-word") => Spread::Words,
                Some("inter-character") => Spread::Letters,
                Some(text) => return Err(format!("Invalid textJustify {text:?}.")),
            },
            hangs: hangs(props)?,
            indent: props.num("indentSize").unwrap_or(0.),
            hanging_indent: props.num("hangingIndentSize").unwrap_or(0.),
            tab_stops: props.nums("tabStops"),
            tab_leader: props.str("tabLeader").unwrap_or("").into(),
            tab_size: match props.get("tabSize") {
                Some(text @ Value::String(_)) => Tab::Pixels(number(text).unwrap_or(0.)),
                size => Tab::Spaces(size.and_then(number).unwrap_or(8.)),
            },
            align: align(props, "align")?.unwrap_or(TextAlign::Start),
            align_last: align(props, "alignLast")?,
            direction: match props.str("direction") {
                Some("rtl") => Direction::Rtl,
                Some("auto") => Direction::Auto,
                _ => Direction::Ltr,
            },
            autofit: Autofit::new(props),
            paragraph_spacing: props.num("paragraphSpacing").unwrap_or(0.),
            orientation: props.num("orientation").unwrap_or(0.) as i32,
            vertical: Vertical::new(props)?,
        })
    }

    /// How a line is aligned: to one side, or both.
    pub fn align_of(&self, last: bool, rtl: bool) -> TextAlign {
        let align = match (last, self.align) {
            (true, align) if self.align_last.is_some() => self.align_last.unwrap_or(align),
            (true, TextAlign::Justify) => TextAlign::Start,
            (_, align) => align,
        };
        match (align, rtl) {
            (TextAlign::Start, false) | (TextAlign::End, true) => TextAlign::Left,
            (TextAlign::Start, true) | (TextAlign::End, false) => TextAlign::Right,
            _ => align,
        }
    }

    /// Whether the lines run from top to bottom, or the other way round.
    pub fn is_turned(&self) -> bool {
        matches!(self.orientation, 90 | 270) || self.vertical.is_some()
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
    /// A box among the text, which then is [`OBJECT`].
    pub inline: Option<Rc<Node>>,
    /// Tells links apart that look the same and lead to the same place. It is
    /// also the id of their tag.
    pub link: i32,
}

/// What Unicode has for something in text that is not text.
pub const OBJECT: &str = "\u{fffc}";

pub struct Text {
    pub style: Rc<Style>,
    pub options: TextOptions,
    pub spans: Vec<Span>,
    pub clip_image: Option<Box<Node>>,
}

/// Columns that the children fill one after the other.
pub struct Columns {
    pub count: usize,
    /// Whether they are all about as high, rather than full.
    pub balanced: bool,
    /// A column with the children in it.
    pub strip: Rc<Node>,
}

impl Columns {
    fn new(props: &Props, children: &mut Vec<Rc<Node>>) -> Result<Option<Self>> {
        let Some(count) = props.get("columnCount") else {
            return Ok(None);
        };
        let count = number(count).filter(|n| (1f32..=1000.).contains(n) && n.fract() == 0.);
        let count = count.ok_or("Invalid columnCount.")? as usize;
        let balanced = match props.str("columnFill") {
            None | Some("balance") => true,
            Some("auto") => false,
            Some(text) => return Err(format!("Invalid columnFill {text:?}.")),
        };
        if count == 1 || props.str("display") == Some("contents") {
            return Ok(None);
        }
        // Those with a place of their own are not part of the columns.
        let absolute = |node: &Rc<Node>| node.props.str("position") == Some("absolute");
        let (absolute, flow) = std::mem::take(children).into_iter().partition(absolute);
        *children = absolute;
        let mut own = Map::new();
        for key in ["alignItems", "gap", "rowGap"] {
            if let Some(value) = props.get(key) {
                own.insert(key.into(), value.clone());
            }
        }
        let strip = Node {
            id: 0,
            kind: Kind::Column,
            props: Props(own),
            children: flow,
            text: None,
            columns: None,
            background: Vec::new(),
            shadows: Vec::new(),
            border: Look::new(&Props(Map::new()))?,
            clip: None,
            effects: None,
            z_index: 0.,
            blends: false,
            link: None,
            anchor: None,
            alt: None,
        };
        Ok(Some(Self {
            count,
            balanced,
            strip: Rc::new(strip),
        }))
    }
}

pub struct Node {
    /// Lets `src/render/render.ts` match metadata to its own nodes.
    pub id: u32,
    pub kind: Kind,
    pub props: Props,
    pub children: Vec<Rc<Node>>,
    pub text: Option<Text>,
    pub columns: Option<Columns>,
    /// From the bottom one to the top one.
    pub background: Vec<Layer>,
    pub shadows: Vec<Shadow>,
    pub border: Look,
    /// `clipPath`. Photos and clip groups clip their content with it, and other
    /// nodes all of themselves.
    pub clip: Option<Clip>,
    pub effects: Option<Box<Effects>>,
    /// Where the node is drawn among its siblings.
    pub z_index: f32,
    /// Whether it or anything in it blends with what is behind it.
    pub blends: bool,
    pub link: Option<Link>,
    /// The name of this place for links.
    pub anchor: Option<String>,
    /// What to read out instead. Empty for decoration.
    pub alt: Option<String>,
}

pub fn parse(json: &str) -> Result<Rc<Node>> {
    let mut document: Value =
        serde_json::from_str(json).map_err(|error| format!("Invalid document: {error}"))?;
    let styles: Vec<Rc<Style>> = match document["styles"].take() {
        Value::Array(list) => list
            .into_iter()
            .enumerate()
            .map(|(id, props)| {
                let props = Props::new(Some(props));
                props.check()?;
                Style::new(id as i32, &props).map(Rc::new)
            })
            .collect::<Result<_>>()?,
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
    props.check()?;
    if let Some(float) = props.str("float") {
        if !matches!(float, "left" | "right" | "none") {
            return Err(format!("Invalid float {float:?}."));
        }
    }
    let children = match value.remove("children") {
        Some(Value::Array(list)) => list,
        _ => Vec::new(),
    };

    let background = layers(props.0.remove("background"), styles)?;
    let mask = layers(props.0.remove("mask"), styles)?;
    let clip = props.str("clipPath").map(Clip::parse).transpose()?;
    let clip = match props.num("clipScale") {
        Some(scale) => clip.map(|clip| clip.scaled(scale)),
        None => clip,
    };
    let mut text = None;
    let mut nodes = Vec::new();
    if kind == Kind::Text {
        let clip_image = match props.0.remove("clipImage") {
            Some(image @ Value::Object(_)) => Some(Box::new(node(image, styles)?)),
            _ => None,
        };
        let mut spans: Vec<Span> = children
            .into_iter()
            .filter_map(|c| span(c, styles).transpose())
            .collect::<Result<_>>()?;
        let mut style = Rc::new(Style::new(-1, &props)?);
        let options = TextOptions::new(&props)?;
        if options.vertical.is_some() {
            let styles = spans.iter_mut().filter_map(|span| span.style.as_mut());
            for style in styles.chain([&mut style]) {
                let font = style.font.with(|font| font.vertical = true);
                Rc::make_mut(style).font = font;
            }
        }
        text = Some(Text {
            style,
            options,
            spans,
            clip_image,
        });
    } else {
        for child in children {
            let child = node(child, styles)?;
            if matches!(child.props.str("float"), Some("left" | "right")) {
                return Err(
                    ".float() is for boxes in a Text, which then flows around them, as in \
                     Text(Photo(\"a.jpg\").float(\"left\"), \"…\")."
                        .into(),
                );
            }
            nodes.push(Rc::new(child));
        }
    }

    // Blend modes only reach as far as the nearest group.
    let inline = text.iter().flat_map(|text: &Text| &text.spans);
    let inline = inline.filter_map(|span| span.inline.as_ref());
    let mut blends = nodes.iter().chain(inline).any(|node| node.blends);
    let effects = if !mask.is_empty() || effect::KEYS.iter().any(|key| props.get(key).is_some()) {
        let mut effects = Effects::new(&props, mask)?;
        effects.isolate |= blends && effects.is_group(clip.is_some());
        blends = effects.blends() || (blends && !effects.isolate);
        Some(Box::new(effects))
    } else {
        None
    };

    let columns = Columns::new(&props, &mut nodes)?;
    Ok(Node {
        id: value.get("id").and_then(Value::as_u64).unwrap_or(0) as u32,
        kind,
        shadows: shadows(props.list("shadows"))?,
        border: Look::new(&props)?,
        z_index: props.num("zIndex").unwrap_or(0.),
        link: props.str("link").map(Link::parse).transpose()?,
        anchor: props.str("anchor").map(Into::into),
        alt: props.str("alt").map(Into::into),
        props,
        children: nodes,
        text,
        columns,
        background,
        clip,
        effects,
        blends,
    })
}

fn layers(value: Option<Value>, styles: &[Rc<Style>]) -> Result<Vec<Layer>> {
    let Some(Value::Array(list)) = value else {
        return Ok(Vec::new());
    };
    list.into_iter().map(|item| layer(item, styles)).collect()
}

/// A colour, gradient, photo or noise, or `{ image, size, position, repeat }`.
fn layer(mut value: Value, styles: &[Rc<Style>]) -> Result<Layer> {
    let image = match &value {
        Value::Object(map) if map.contains_key("image") && !map.contains_key("type") => {
            value["image"].take()
        }
        _ => return Ok(Layer::new(layer_image(value, styles)?)),
    };
    Layer::new(layer_image(image, styles)?).placed(&value)
}

fn layer_image(value: Value, styles: &[Rc<Style>]) -> Result<Image> {
    if let Value::String(text) = &value {
        return color::parse(text).map(Image::Color);
    }
    match value.get("type").and_then(Value::as_str) {
        Some("photo") => Ok(Image::Photo(Box::new(node(value, styles)?))),
        Some("noise") => Noise::parse(&value).map(Image::Noise),
        _ => Gradient::parse(&value).map(Image::Gradient),
    }
}

/// A bare string, `[style, string]`, `[style, string, id]`, or a node.
fn span(value: Value, styles: &[Rc<Style>]) -> Result<Option<Span>> {
    Ok(match value {
        Value::String(text) => Some(Span {
            style: None,
            text,
            inline: None,
            link: 0,
        }),
        Value::Array(mut parts) if parts.len() >= 2 => {
            let text = parts[1].take();
            let style = parts[0].as_u64();
            let style = style.and_then(|index| styles.get(index as usize));
            match (text, style) {
                (Value::String(text), style) if style.is_some() || parts[0].is_null() => {
                    Some(Span {
                        style: style.cloned(),
                        text,
                        inline: None,
                        link: parts.get(2).and_then(Value::as_i64).unwrap_or(0) as i32,
                    })
                }
                _ => None,
            }
        }
        value @ Value::Object(_) => Some(Span {
            style: None,
            text: OBJECT.into(),
            inline: Some(Rc::new(node(value, styles)?)),
            link: 0,
        }),
        _ => None,
    })
}
