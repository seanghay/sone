//! A parsed and laid out document, ready to draw as often as needed.
use std::rc::Rc;

use serde_json::{json, Value};
use skia_safe::{ClipOp, Image, Picture, PictureRecorder, Rect};

use crate::engine::{
    css::color,
    doc,
    layout::pages,
    layout::{Boxed, Context, Space},
    paint::{frame, Painter},
    text::fonts::{Faces, Fonts},
    text::{describe, place},
    Result,
};

pub struct Document {
    root: Boxed,
    images: Vec<Image>,
    /// What it was laid out with. Its glyphs only make sense in these, even if
    /// fonts have come or gone since.
    faces: Faces,
}

/// One recording of a document, or of a page of it.
pub struct Page {
    pub width: f32,
    pub height: f32,
    /// Where the document's origin goes.
    pub x: f32,
    pub y: f32,
    /// Limit drawing to this vertical band: top and height.
    pub clip: Option<(f32, f32)>,
}

impl Page {
    /// Width, height, x, y and optionally the band's top and height.
    pub fn new(values: &[f32]) -> Result<Self> {
        let (&[width, height, x, y], band) = values.split_first_chunk().ok_or("Invalid page.")?;
        Ok(Self {
            width,
            height,
            x,
            y,
            clip: match band {
                [top, height] => Some((*top, *height)),
                _ => None,
            },
        })
    }
}

impl Document {
    pub fn new(
        fonts: &mut Fonts,
        json: &str,
        images: Vec<Image>,
        width: Option<f32>,
        height: Option<f32>,
    ) -> Result<Self> {
        let node = doc::parse(json)?;
        let root = Context::new(fonts).layout(&node, Space { width, height })?;
        let faces = fonts.faces().clone();
        Ok(Self {
            root,
            images,
            faces,
        })
    }

    pub fn size(&self) -> (f32, f32) {
        (self.root.width, self.root.height)
    }

    pub fn draw(
        &self,
        fonts: &mut Fonts,
        page: &Page,
        background: Option<&str>,
    ) -> Result<Picture> {
        let mut original;
        let fonts = if Rc::ptr_eq(fonts.faces(), &self.faces) {
            fonts
        } else {
            original = Fonts::with(self.faces.clone());
            &mut original
        };
        let mut recorder = PictureRecorder::new();
        let area = Rect::from_wh(page.width, page.height);
        let canvas = recorder.begin_recording(area, false);
        if let Some(color) = background {
            canvas.draw_rect(area, &skia_safe::Paint::new(color::parse(color), None));
        }
        if let Some((top, height)) = page.clip {
            let band = Rect::from_xywh(0., top, page.width, height);
            canvas.clip_rect(band, ClipOp::Intersect, true);
        }
        canvas.translate((page.x, page.y));
        Painter {
            canvas,
            fonts,
            images: &self.images,
        }
        .document(&self.root)?;
        recorder
            .finish_recording_as_picture(None)
            .ok_or_else(|| "Failed to record.".into())
    }

    pub fn breaks(&self, page_height: f32) -> Vec<f32> {
        pages::breaks(&self.root, page_height)
    }

    pub fn metadata(&self) -> String {
        metadata(&self.root, 0., 0.).to_string()
    }
}

fn sides(rect: taffy::Rect<f32>) -> Value {
    json!({ "top": rect.top, "left": rect.left, "right": rect.right, "bottom": rect.bottom })
}

fn metadata(item: &Boxed, x: f32, y: f32) -> Value {
    let children = item.children.iter();
    let children = children.map(|child| metadata(child, x + child.x, y + child.y));
    let mut out = json!({
        "id": item.node.id,
        "x": x,
        "y": y,
        "width": item.width,
        "height": item.height,
        "position": sides(item.position),
        "padding": sides(item.padding),
        "margin": sides(item.margin),
        "children": children.collect::<Vec<_>>(),
    });
    if let (Some(layout), Some(text)) = (&item.text, &item.node.text) {
        // Positions are reported as if the text was not turned.
        let frame = frame(item, text, 0, (x, y));
        let placed = place(&layout.paragraphs, &text.options, frame);
        out["blocks"] = describe(&layout.paragraphs, &placed, frame);
        out["size"] = layout.style.font.size.into();
        out["textScale"] = layout.style.font.scale.into();
    }
    out
}
