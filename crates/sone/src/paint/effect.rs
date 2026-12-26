//! What applies to a node as a whole: transforms, opacity, filters, blending,
//! clipping and masks.
use serde_json::Value;
use skia_safe::{
    canvas::SaveLayerRec, luma_color_filter, BlendMode, ClipOp, ImageFilter, Matrix, Rect, TileMode,
};

use super::{
    border::{Line, Look},
    faded, fill, filter,
    layer::Layer,
    shape,
    svg::Mark,
    Painter, BLACK,
};
use crate::{
    css::length::{Length, Position},
    doc::{Kind, Node, Props},
    error::Result,
};

pub struct Transform {
    /// Percentages are of the node's own size.
    translate: (Length, Length),
    rotate: f32,
    scale: (f32, f32),
    skew: (f32, f32),
    origin: Position,
}

impl Transform {
    fn new(props: &Props) -> Result<Option<Self>> {
        const KEYS: [&str; 5] = ["translateX", "translateY", "rotation", "scale", "skew"];
        if KEYS.iter().all(|key| props.get(key).is_none()) {
            return Ok(None);
        }
        let pair = |key, default| match props.nums(key)[..] {
            [x, y] => (x, y),
            _ => (default, default),
        };
        let shift = |key| props.length(key).unwrap_or_default();
        Ok(Some(Self {
            translate: (shift("translateX"), shift("translateY")),
            rotate: props.num("rotation").unwrap_or(0.),
            scale: pair("scale", 1.),
            skew: pair("skew", 0.),
            origin: match props.str("transformOrigin") {
                Some(text) => Position::parse(text)?,
                None => Position::CENTER,
            },
        }))
    }

    /// In the coordinates `area` is in.
    pub fn matrix(&self, area: Rect) -> Matrix {
        let (width, height) = (area.width(), area.height());
        let origin = (
            area.left + self.origin.x.at(width),
            area.top + self.origin.y.at(height),
        );
        let mut matrix = Matrix::translate((
            self.translate.0.at(width) + origin.0,
            self.translate.1.at(height) + origin.1,
        ));
        matrix.pre_rotate(self.rotate, None);
        matrix.pre_scale(self.scale, None);
        let tan = |degrees: f32| degrees.to_radians().tan();
        matrix.pre_skew((tan(self.skew.0), tan(self.skew.1)), None);
        matrix.pre_translate((-origin.0, -origin.1));
        matrix
    }
}

pub struct Outline {
    pub width: f32,
    pub offset: f32,
    pub look: Look,
}

/// Only nodes that need any of this have it, so that others cost nothing.
pub struct Effects {
    pub transform: Option<Transform>,
    opacity: f32,
    filter: Option<ImageFilter>,
    backdrop: Option<ImageFilter>,
    blend: BlendMode,
    /// Whether blend modes inside only see what is inside.
    pub isolate: bool,
    ordered: bool,
    mask: Vec<Layer>,
    luminance: bool,
    pub outline: Option<Outline>,
}

/// Props that make a node need [`Effects`].
pub const KEYS: &[&str] = &[
    "backdropFilter",
    "blendMode",
    "clipPath",
    "filters",
    "isolate",
    "mask",
    "opacity",
    "outlineWidth",
    "rotation",
    "scale",
    "skew",
    "translateX",
    "translateY",
    "zIndex",
];

fn blend(name: &str) -> Result<BlendMode> {
    Ok(match name {
        "normal" => BlendMode::SrcOver,
        "multiply" => BlendMode::Multiply,
        "screen" => BlendMode::Screen,
        "overlay" => BlendMode::Overlay,
        "darken" => BlendMode::Darken,
        "lighten" => BlendMode::Lighten,
        "color-dodge" => BlendMode::ColorDodge,
        "color-burn" => BlendMode::ColorBurn,
        "hard-light" => BlendMode::HardLight,
        "soft-light" => BlendMode::SoftLight,
        "difference" => BlendMode::Difference,
        "exclusion" => BlendMode::Exclusion,
        "hue" => BlendMode::Hue,
        "saturation" => BlendMode::Saturation,
        "color" => BlendMode::Color,
        "luminosity" => BlendMode::Luminosity,
        "plus-lighter" => BlendMode::Plus,
        _ => return Err(format!("Invalid blend mode {name:?}.")),
    })
}

impl Effects {
    pub fn blends(&self) -> bool {
        self.blend != BlendMode::SrcOver
    }

    /// Whether CSS makes a group of the node, which isolates it. `clips` says
    /// whether it has a clip path.
    pub fn is_group(&self, clips: bool) -> bool {
        clips || self.ordered || self.transform.is_some() || self.needs_layer()
    }

    fn needs_layer(&self) -> bool {
        self.opacity < 1.
            || self.isolate
            || self.blends()
            || self.filter.is_some()
            || self.backdrop.is_some()
            || !self.mask.is_empty()
    }

    pub fn new(props: &Props, mask: Vec<Layer>) -> Result<Self> {
        let filters = props.list("filters").iter().filter_map(Value::as_str);
        let outline = match props.num("outlineWidth").filter(|width| *width > 0.) {
            Some(width) => Some(Outline {
                width,
                offset: props.num("outlineOffset").unwrap_or(0.),
                look: Look {
                    lines: [match props.str("outlineStyle") {
                        Some(name) => Line::parse(name)
                            .ok_or_else(|| format!("Invalid outline style {name:?}."))?,
                        None => Line::Solid,
                    }; 4],
                    colors: [props.color("outlineColor")?.unwrap_or(BLACK); 4],
                },
            }),
            None => None,
        };
        Ok(Self {
            transform: Transform::new(props)?,
            opacity: props.num("opacity").unwrap_or(1.),
            filter: filter::parse(filters)?,
            backdrop: filter::parse(props.str("backdropFilter").into_iter())?,
            blend: props
                .str("blendMode")
                .map_or(Ok(BlendMode::SrcOver), blend)?,
            isolate: props.flag("isolate"),
            ordered: props.get("zIndex").is_some(),
            mask,
            luminance: props.str("maskMode") == Some("luminance"),
            outline,
        })
    }
}

impl Painter<'_> {
    /// Draw a node with its effects. The order is that of CSS: filters come
    /// first, then clipping, masks, opacity and blending, all inside the
    /// transform.
    pub fn group(
        &mut self,
        node: &Node,
        area: Rect,
        draw: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        let Some(effects) = &node.effects else {
            return draw(self);
        };
        self.layered |= effects.needs_layer();
        self.scoped(|p| {
            if let Some(transform) = &effects.transform {
                p.canvas.concat(&transform.matrix(area));
            }
            if p.svg {
                return p.svg_group(node, effects, area, draw);
            }
            if let (Some(clip), false) = (
                &node.clip,
                matches!(node.kind, Kind::Photo | Kind::ClipGroup),
            ) {
                p.clip(&clip.path((area.width(), area.height())), area, true);
            }
            if let Some(filter) = &effects.backdrop {
                p.backdrop(node, filter, effects.opacity, area);
            }

            let mut whole = faded(fill(BLACK), effects.opacity);
            whole.set_blend_mode(effects.blend);
            let masked = !effects.mask.is_empty();
            let mut content = match masked {
                true => fill(BLACK),
                false => whole.clone(),
            };
            content.set_image_filter(effects.filter.clone());
            // A layer costs a buffer of its own, so only open one when something
            // needs it.
            if masked {
                p.canvas.save_layer(&SaveLayerRec::default().paint(&whole));
            }
            let grouped = effects.opacity < 1. || effects.blends() || effects.isolate;
            if effects.filter.is_some() || (grouped && !masked) {
                let depth = p
                    .canvas
                    .save_layer(&SaveLayerRec::default().paint(&content));
                let result = draw(p);
                p.canvas.restore_to_count(depth);
                result?;
            } else {
                draw(p)?;
            }
            if masked {
                let mut keep = fill(BLACK);
                keep.set_blend_mode(BlendMode::DstIn);
                if effects.luminance {
                    keep.set_color_filter(luma_color_filter::new());
                }
                p.canvas.save_layer(&SaveLayerRec::default().paint(&keep));
                p.canvas.clip_rect(area, ClipOp::Intersect, true);
                p.layers(&effects.mask, area, area)?;
            }
            Ok(())
        })
    }

    /// The same for SVG, which cannot do backdrop filters.
    fn svg_group(
        &mut self,
        node: &Node,
        effects: &Effects,
        area: Rect,
        draw: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        let mut attributes = String::new();
        if effects.opacity < 1. {
            attributes += &format!("opacity=\"{}\" ", effects.opacity.max(0.));
        }
        if effects.isolate || effects.blends() {
            // The name is known to be valid, or `Effects` would not exist.
            let name = node.props.str("blendMode").unwrap_or("normal");
            attributes += &format!("style=\"mix-blend-mode:{name};isolation:isolate\"");
        }
        let filtered = |p: &mut Self| {
            if effects.filter.is_none() {
                return draw(p);
            }
            let filters = node.props.list("filters").iter().filter_map(Value::as_str);
            let elements = filter::elements(filters, &p.canvas.local_to_device_as_3x3())?;
            p.filtered(&elements, draw)
        };
        let clipped = |p: &mut Self| {
            if let (Some(clip), false) = (
                &node.clip,
                matches!(node.kind, Kind::Photo | Kind::ClipGroup),
            ) {
                p.clip(&clip.path((area.width(), area.height())), area, true);
            }
            if effects.mask.is_empty() {
                return filtered(p);
            }
            let mask = |p: &mut Self| {
                p.canvas.clip_rect(area, ClipOp::Intersect, true);
                p.layers(&effects.mask, area, area)
            };
            p.masked(effects.luminance, mask, filtered)
        };
        if attributes.is_empty() {
            return clipped(self);
        }
        // Outside the clip, which would keep blending from what is behind it.
        self.mark(Mark::Open(attributes.trim_end()));
        let result = self.scoped(clipped);
        self.mark(Mark::Close);
        result
    }

    /// Draw what is behind a node again, through a filter.
    fn backdrop(&mut self, node: &Node, filter: &ImageFilter, opacity: f32, area: Rect) {
        let outline = shape::outline(&node.props, area.width(), area.height(), true);
        self.canvas.save();
        self.clip(&outline, area, true);
        let paint = faded(fill(BLACK), opacity);
        // As in Chrome, nothing from outside the box bleeds in.
        let layer = SaveLayerRec::default()
            .bounds(&area)
            .backdrop(filter)
            .backdrop_tile_mode(TileMode::Mirror)
            .paint(&paint);
        self.canvas.save_layer(&layer);
        self.canvas.restore();
        self.canvas.restore();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transforms_turn_around_their_origin() {
        let area = Rect::from_xywh(10., 20., 100., 50.);
        let transform = |rotate, scale, skew, origin: &str| Transform {
            translate: (Length::px(0.), Length::percent(1.)),
            rotate,
            scale,
            skew,
            origin: Position::parse(origin).unwrap(),
        };
        let at = |t: Transform, x: f32, y: f32| {
            let p = t.matrix(area).map_point((x, y));
            (p.x.round(), p.y.round())
        };
        // All of them move down by the height.
        let half_turn = || transform(180., (1., 1.), (0., 0.), "center");
        assert_eq!(at(half_turn(), 10., 20.), (110., 120.));
        let corner = transform(90., (1., 1.), (0., 0.), "left top");
        assert_eq!(at(corner, 110., 20.), (10., 170.));
        let grown = transform(0., (2., 3.), (0., 0.), "10px 10px");
        assert_eq!(at(grown, 30., 40.), (40., 110.));
        let leaning = transform(0., (1., 1.), (45., 0.), "0 0");
        assert_eq!(at(leaning, 10., 40.), (30., 90.));
    }

    #[test]
    fn knows_the_css_blend_modes() {
        assert_eq!(blend("multiply"), Ok(BlendMode::Multiply));
        assert!(blend("mulitply").is_err());
    }
}
