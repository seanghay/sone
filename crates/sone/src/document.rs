//! A parsed and laid out document, ready to draw as often as needed.
use std::{cell::Cell, rc::Rc};

use skia_safe::{ClipOp, Rect};

use crate::{
    css::color,
    doc::{self, Node},
    error::Result,
    layout::{
        columns::{self, Room},
        pages,
    },
    layout::{Boxed, Context, Space},
    metadata::metadata,
    paint::{
        images::Graphic,
        pdf::{begin, Output},
        record, Drawing, Painter, ALL,
    },
    text::fonts::{Faces, Fonts},
};

pub struct Document {
    root: Boxed,
    space: Space,
    images: Vec<Graphic>,
    /// What it was laid out with. Its glyphs only make sense in these, even if
    /// fonts have come or gone since.
    faces: Faces,
    /// What the user should know about it.
    pub notes: Vec<String>,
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
    /// The part that belongs to this page alone, from top to bottom. Only the
    /// background of the root goes on below it.
    pub band: (f32, f32),
}

impl Page {
    /// Width, height, x, y and optionally the top and height of `clip`, and then
    /// `band`.
    pub fn new(values: &[f32]) -> Result<Self> {
        let (&[width, height, x, y], rest) = values.split_first_chunk().ok_or("Invalid page.")?;
        Ok(Self {
            width,
            height,
            x,
            y,
            clip: match rest {
                [top, height, ..] => Some((*top, *height)),
                _ => None,
            },
            band: match rest {
                [_, _, from, to] => (*from, *to),
                _ => ALL,
            },
        })
    }
}

/// `fonts`, or those a document was laid out with if they are others.
fn same_fonts<'a>(
    fonts: &'a mut Fonts,
    faces: &Faces,
    original: &'a mut Option<Fonts>,
) -> &'a mut Fonts {
    if Rc::ptr_eq(fonts.faces(), faces) {
        return fonts;
    }
    original.insert(Fonts::with(faces.clone()))
}

impl Document {
    pub fn new(
        fonts: &mut Fonts,
        json: &str,
        images: Vec<Graphic>,
        width: Option<f32>,
        height: Option<f32>,
    ) -> Result<Self> {
        let node = doc::parse(json)?;
        let space = Space { width, height };
        let root = Context::new(fonts).layout(&node, space)?;
        let faces = fonts.faces().clone();
        Ok(Self {
            root,
            space,
            images,
            faces,
            notes: fonts.notes(),
        })
    }

    pub fn size(&self) -> (f32, f32) {
        (self.root.width, self.root.height)
    }

    /// Record a page.
    pub fn draw(
        &self,
        fonts: &mut Fonts,
        page: &Page,
        background: Option<&str>,
        output: Output,
    ) -> Result<Drawing> {
        let mut original = None;
        let fonts = same_fonts(fonts, &self.faces, &mut original);
        let area = Rect::from_wh(page.width, page.height);
        let end = page.band.1;
        let cut = (end < page.height)
            .then(|| Rect::new(0., 0., page.width, end).with_offset((-page.x, -page.y)));
        let layered = Cell::new(false);
        let mut version = |svg| {
            record(area, |canvas| {
                begin(canvas, output);
                if let Some(color) = background {
                    canvas.draw_rect(area, &skia_safe::Paint::new(color::parse(color)?, None));
                }
                if let Some((top, height)) = page.clip {
                    let band = Rect::from_xywh(0., top, page.width, height);
                    canvas.clip_rect(band, ClipOp::Intersect, true);
                }
                canvas.translate((page.x, page.y));
                let mut painter = Painter::new(canvas, fonts, &self.images, output, svg, page.band);
                let result = painter.document(&self.root, cut);
                layered.set(painter.layered);
                result
            })
        };
        let picture = version(false)?;
        let svg = output == Output::Any && layered.get();
        let svg = svg.then(|| version(true)).transpose()?;
        Ok(Drawing { picture, svg })
    }

    /// Where each page after the first begins, and where the last one ends.
    /// Columns that go on over several pages are laid out again for that.
    pub fn breaks(&mut self, fonts: &mut Fonts, page_height: f32) -> Result<Vec<f32>> {
        let mut original = None;
        let mut context = Context::new(same_fonts(fonts, &self.faces, &mut original));
        let mut done: Vec<Rc<Node>> = Vec::new();
        loop {
            // Dividing one moves those below it.
            let mut left = columns::divisible(&self.root).into_iter();
            let next = left.find(|(_, _, node)| !done.iter().any(|n| Rc::ptr_eq(n, node)));
            let Some((top, bottom, node)) = next else {
                return Ok(pages::breaks(&self.root, page_height));
            };
            let page = pages::page_of(&self.root, page_height, &node, top);
            let end = (page + page_height).floor();
            if bottom > end {
                let room = Room::Pages((end - top).max(0.), page_height.floor());
                context.rooms.insert(Rc::as_ptr(&node), room);
                self.root = context.layout(&self.root.node.clone(), self.space)?;
            }
            done.push(node);
        }
    }

    pub fn metadata(&self) -> String {
        metadata(&self.root)
    }
}
