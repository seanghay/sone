//! A parsed and laid out document, ready to draw as often as needed.
use std::{cell::Cell, rc::Rc};

use skia_safe::{ClipOp, Image, Rect};

use crate::{
    css::color,
    doc,
    error::Result,
    layout::pages,
    layout::{Boxed, Context, Space},
    metadata::metadata,
    paint::{record, Drawing, Painter},
    text::fonts::{Faces, Fonts},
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

    /// Record a page. With `svg`, the drawing can also be exported as one.
    pub fn draw(
        &self,
        fonts: &mut Fonts,
        page: &Page,
        background: Option<&str>,
        svg: bool,
    ) -> Result<Drawing> {
        let mut original;
        let fonts = if Rc::ptr_eq(fonts.faces(), &self.faces) {
            fonts
        } else {
            original = Fonts::with(self.faces.clone());
            &mut original
        };
        let area = Rect::from_wh(page.width, page.height);
        let layered = Cell::new(false);
        let mut version = |svg| {
            record(area, |canvas| {
                if let Some(color) = background {
                    canvas.draw_rect(area, &skia_safe::Paint::new(color::parse(color)?, None));
                }
                if let Some((top, height)) = page.clip {
                    let band = Rect::from_xywh(0., top, page.width, height);
                    canvas.clip_rect(band, ClipOp::Intersect, true);
                }
                canvas.translate((page.x, page.y));
                let mut painter = Painter::new(canvas, fonts, &self.images, svg);
                let result = painter.document(&self.root);
                layered.set(painter.layered);
                result
            })
        };
        let picture = version(false)?;
        let svg = (svg && layered.get()).then(|| version(true)).transpose()?;
        Ok(Drawing { picture, svg })
    }

    pub fn breaks(&self, page_height: f32) -> Vec<f32> {
        pages::breaks(&self.root, page_height)
    }

    pub fn metadata(&self) -> String {
        metadata(&self.root)
    }
}
