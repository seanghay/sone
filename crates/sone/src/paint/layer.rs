//! Backgrounds and masks: a paint, and how to size, place and repeat it.
use serde_json::Value;
use skia_safe::{color_filters, shaders, Color4f, ISize, Matrix, Paint, Rect};

use super::{
    fill,
    pdf::Output,
    svg::{self, Brush},
    Grid, Painter, ALL, BLACK,
};
use crate::{
    css::{
        color::{self, words},
        length::{Length, Position},
    },
    doc::{number, Node},
    error::Result,
    paint::gradient::Gradient,
};

pub enum Image {
    Color(Color4f),
    Gradient(Gradient),
    Photo(Box<Node>),
    Noise(Noise),
}

/// Grain, from Perlin noise.
pub struct Noise {
    turbulence: bool,
    /// How often it changes per pixel.
    frequency: (f32, f32),
    octaves: usize,
    seed: f32,
    color: Color4f,
}

impl Noise {
    pub fn parse(value: &Value) -> Result<Self> {
        let num = |key, default| value.get(key).and_then(number).unwrap_or(default);
        let frequency = match value.get("frequency") {
            Some(Value::Array(pair)) => {
                let at = |i: usize| pair.get(i).and_then(number).unwrap_or(0.8);
                (at(0), at(1))
            }
            _ => (num("frequency", 0.8), num("frequency", 0.8)),
        };
        let mut color = match value.get("color").and_then(Value::as_str) {
            Some(color) => color::parse(color)?,
            None => BLACK,
        };
        color.a *= num("opacity", 0.15).clamp(0., 1.);
        Ok(Self {
            turbulence: value.get("turbulence").and_then(Value::as_bool) == Some(true),
            frequency: (frequency.0.max(0.), frequency.1.max(0.)),
            octaves: num("octaves", 3.).clamp(1., 10.) as usize,
            seed: num("seed", 0.),
            color,
        })
    }

    fn paint(&self, area: Rect) -> Option<Paint> {
        let (frequency, octaves) = (self.frequency, self.octaves);
        let tile = ISize::new(0, 0);
        let noise = match self.turbulence {
            true => shaders::turbulence(frequency, octaves, self.seed, tile),
            false => shaders::fractal_noise(frequency, octaves, self.seed, tile),
        }?;
        // One channel of the noise becomes the opacity of the colour. It stays
        // near its middle, so stretch it to use the whole range.
        let Color4f { r, g, b, a } = self.color;
        let (scale, shift) = match self.turbulence {
            true => (2., 0.),
            false => (2.5, -0.75),
        };
        #[rustfmt::skip]
        let matrix = [
            0., 0., 0., 0., r,
            0., 0., 0., 0., g,
            0., 0., 0., 0., b,
            scale * a, 0., 0., 0., shift * a,
        ];
        let origin = Matrix::translate((area.left, area.top));
        let noise = noise.with_local_matrix(&origin);
        let mut paint = fill(BLACK);
        paint.set_shader(noise.with_color_filter(color_filters::matrix_row_major(&matrix, None)));
        Some(paint)
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Size {
    Cover,
    Contain,
    /// Width and height, where `None` follows from the other one.
    Fixed(Option<Length>, Option<Length>),
}

impl Size {
    fn read(text: &str) -> Option<Self> {
        let side = |word: &str| match word {
            "auto" => Some(None),
            word => {
                let length = Length::read(word)?;
                (length.px >= 0. || length.percent != 0.).then_some(Some(length))
            }
        };
        Some(match words(&text.to_ascii_lowercase())[..] {
            ["cover"] => Self::Cover,
            ["contain"] => Self::Contain,
            [width] => Self::Fixed(side(width)?, None),
            [width, height] => Self::Fixed(side(width)?, side(height)?),
            _ => return None,
        })
    }

    /// `natural` is the size of a photo. Gradients have none.
    fn of(self, area: (f32, f32), natural: Option<(f32, f32)>) -> (f32, f32) {
        let Some((width, height)) = natural.filter(|(w, h)| *w > 0. && *h > 0.) else {
            return match self {
                Self::Fixed(width, height) => (
                    width.map_or(area.0, |w| w.at(area.0)),
                    height.map_or(area.1, |h| h.at(area.1)),
                ),
                _ => area,
            };
        };
        let scale = match self {
            Self::Cover => (area.0 / width).max(area.1 / height),
            Self::Contain => (area.0 / width).min(area.1 / height),
            Self::Fixed(x, y) => {
                return match (x.map(|x| x.at(area.0)), y.map(|y| y.at(area.1))) {
                    (Some(x), Some(y)) => (x, y),
                    (Some(x), None) => (x, x * height / width),
                    (None, Some(y)) => (y * width / height, y),
                    (None, None) => (width, height),
                }
            }
        };
        (width * scale, height * scale)
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Repeat {
    Repeat,
    Never,
    /// Whole tiles with the rest of the space between them.
    Space,
    /// Whole tiles, resized to fit.
    Round,
}

impl Repeat {
    fn read(text: &str) -> Option<(Self, Self)> {
        let one = |word: &str| {
            Some(match word {
                "repeat" => Self::Repeat,
                "no-repeat" => Self::Never,
                "space" => Self::Space,
                "round" => Self::Round,
                _ => return None,
            })
        };
        Some(match words(text)[..] {
            ["repeat-x"] => (Self::Repeat, Self::Never),
            ["repeat-y"] => (Self::Never, Self::Repeat),
            [both] => (one(both)?, one(both)?),
            [x, y] => (one(x)?, one(y)?),
            _ => return None,
        })
    }
}

/// Where tiles go along one side of a box.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Track {
    start: f32,
    step: f32,
    count: usize,
    size: f32,
}

/// Place tiles in `origin` and repeat them over `area`. Both are the start and
/// the end of a side.
fn track(repeat: Repeat, area: (f32, f32), origin: (f32, f32), size: f32, at: Length) -> Track {
    let length = origin.1 - origin.0;
    let mut size = size;
    if repeat == Repeat::Round {
        size = length / (length / size).round().max(1.);
    }
    let mut first = origin.0 + at.px + at.percent * (length - size);
    let mut step = size;
    let fit = (length / size + 1e-3).floor();
    if repeat == Repeat::Space && fit >= 2. {
        first = origin.0;
        step += (length - fit * size) / (fit - 1.);
    } else if matches!(repeat, Repeat::Never | Repeat::Space) {
        return Track {
            start: first,
            step,
            count: 1,
            size,
        };
    }
    // Go back or ahead to the first one in sight.
    let start = first - ((first - area.0) / step - 1e-3).ceil() * step;
    Track {
        start,
        step,
        count: ((area.1 - start) / step - 1e-3).ceil().max(1.) as usize,
        size,
    }
}

/// How to size, place and repeat an image.
struct Place {
    /// `None` fills the box, as a photo's `scaleType` says.
    size: Option<Size>,
    position: Position,
    repeat: (Repeat, Repeat),
}

pub struct Layer {
    pub image: Image,
    /// `None` fills the box, border included.
    place: Option<Place>,
}

/// More tiles than this are drawn as a pattern. That is faster, but a pattern is
/// made of pixels in a PDF.
const MANY: usize = 4000;

impl Layer {
    pub fn new(image: Image) -> Self {
        Self { image, place: None }
    }

    /// Read `size`, `position` and `repeat`.
    pub fn placed(mut self, value: &Value) -> Result<Self> {
        let text = |key| match value.get(key) {
            Some(Value::String(text)) => Some(text.clone()),
            Some(Value::Number(number)) => Some(number.to_string()),
            _ => None,
        };
        let invalid = |key, text| format!("Invalid background {key} {text:?}.");
        let mut place = Place {
            size: None,
            position: Position {
                x: Length::px(0.),
                y: Length::px(0.),
            },
            repeat: (Repeat::Repeat, Repeat::Repeat),
        };
        if let Some(size) = text("size") {
            place.size = Some(Size::read(&size).ok_or_else(|| invalid("size", size))?);
        }
        if let Some(position) = text("position") {
            place.position = Position::parse(&position)?;
        }
        if let Some(repeat) = text("repeat") {
            place.repeat = Repeat::read(&repeat).ok_or_else(|| invalid("repeat", repeat))?;
        }
        self.place = Some(place);
        Ok(self)
    }

    pub fn is_opaque(&self) -> bool {
        matches!(self.image, Image::Color(color) if color.a >= 1.)
    }
}

impl Painter<'_> {
    /// Fill `area` with layers. Those with a place have it in `origin`, which is
    /// the area without its border.
    pub fn layers(&mut self, layers: &[Layer], area: Rect, origin: Rect) -> Result<()> {
        for Layer { image, place } in layers {
            match place {
                _ if area.is_empty() => {}
                Some(place) if !matches!(image, Image::Color(_)) => {
                    self.tiles(image, place, area, origin)?;
                }
                _ => self.tile(image, area, true)?,
            }
        }
        Ok(())
    }

    fn tiles(&mut self, image: &Image, place: &Place, area: Rect, origin: Rect) -> Result<()> {
        let natural = match image {
            Image::Photo(photo) => self.image(photo).map(|image| {
                let (width, height) = image.size();
                (width as f32, height as f32)
            }),
            _ => None,
        };
        let whole = (origin.width(), origin.height());
        let size = place.size.map_or(whole, |size| size.of(whole, natural));
        // Nothing smaller could be seen, and there would be no end to it.
        if size.0 < 0.01 || size.1 < 0.01 {
            return Ok(());
        }
        let ((left, right), (top, bottom)) = (
            ((area.left, area.right), (origin.left, origin.right)),
            ((area.top, area.bottom), (origin.top, origin.bottom)),
        );
        let x = track(place.repeat.0, left, right, size.0, place.position.x);
        let y = track(place.repeat.1, top, bottom, size.1, place.position.y);
        // Rounding one side keeps the shape of a photo if the other is `auto`.
        let (x, y) = match (place.size, place.repeat, natural) {
            (Some(Size::Fixed(_, None)), (Repeat::Round, other), Some(_))
                if other != Repeat::Round =>
            {
                let height = size.1 * x.size / size.0;
                (x, track(other, top, bottom, height, place.position.y))
            }
            (Some(Size::Fixed(None, _)), (other, Repeat::Round), Some(_))
                if other != Repeat::Round =>
            {
                let width = size.0 * y.size / size.1;
                (track(other, left, right, width, place.position.x), y)
            }
            _ => (x, y),
        };
        let first = Rect::from_xywh(x.start, y.start, x.size, y.size);
        if x.count.saturating_mul(y.count) > MANY {
            return self.pattern(image, area, first, (x.step, y.step));
        }
        // Edges between tiles would show if they were smooth.
        let smooth = x.count * y.count == 1;
        for row in 0..y.count {
            for column in 0..x.count {
                let by = (column as f32 * x.step, row as f32 * y.step);
                self.tile(image, first.with_offset(by), smooth)?;
            }
        }
        Ok(())
    }

    fn pattern(&mut self, image: &Image, area: Rect, first: Rect, step: (f32, f32)) -> Result<()> {
        let tile = Rect::from_xywh(first.left, first.top, step.0, step.1);
        let (fonts, images) = (&mut *self.fonts, self.images);
        let drawn = svg::image(tile, 4., |canvas| {
            let mut painter = Painter::new(
                canvas,
                fonts,
                images,
                Output::Image,
                false,
                ALL,
                Grid::new(0., (0., 0.)),
            );
            painter.tile(image, first, false)
        })?;
        self.layered = true;
        let Some(brush) = drawn.and_then(|i| svg::tiled(&i, tile)) else {
            return Ok(());
        };
        self.fill_rect(area, &brush)
    }

    fn tile(&mut self, image: &Image, area: Rect, smooth: bool) -> Result<()> {
        let mut brush = match image {
            Image::Color(color) => Brush::new(fill(*color)),
            Image::Gradient(value) => match self.gradient(value, area) {
                Some(brush) => brush,
                None => return Ok(()),
            },
            Image::Noise(noise) => match noise.paint(area) {
                Some(paint) => self.pixels(paint, area),
                None => return Ok(()),
            },
            Image::Photo(photo) => {
                return self.group(photo, area, |p| p.photo(photo, None, area, smooth));
            }
        };
        brush.paint.set_anti_alias(smooth);
        self.fill_rect(area, &brush)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(repeat: &str, area: f32, size: f32, at: &str) -> (f32, f32, usize, f32) {
        let at = Length::read(at).unwrap();
        let repeat = Repeat::read(repeat).unwrap().0;
        let track = track(repeat, (0., area), (0., area), size, at);
        (track.start, track.step, track.count, track.size)
    }

    #[test]
    fn places_tiles() {
        assert_eq!(read("repeat", 100., 25., "0"), (0., 25., 4, 25.));
        assert_eq!(read("repeat", 100., 30., "0"), (0., 30., 4, 30.));
        assert_eq!(read("repeat", 100., 30., "10px"), (-20., 30., 4, 30.));
        assert_eq!(read("repeat", 100., 30., "-70px"), (-10., 30., 4, 30.));
        assert_eq!(read("repeat", 100., 40., "50%"), (-10., 40., 3, 40.));
        assert_eq!(read("no-repeat", 100., 30., "100%"), (70., 30., 1, 30.));
        assert_eq!(read("space", 100., 30., "50%"), (0., 35., 3, 30.));
        assert_eq!(read("space", 50., 30., "50%"), (10., 30., 1, 30.));
        assert_eq!(read("round", 100., 30., "0"), (0., 100. / 3., 3, 100. / 3.));
        assert_eq!(read("round", 10., 30., "0"), (0., 10., 1, 10.));
    }

    #[test]
    fn repeats_tiles_under_the_border() {
        let zero = Length::px(0.);
        let under = track(Repeat::Repeat, (0., 100.), (10., 90.), 40., zero);
        assert_eq!((under.start, under.count), (-30., 4));
        let spaced = track(Repeat::Space, (0., 100.), (10., 90.), 30., zero);
        assert_eq!((spaced.start, spaced.step, spaced.count), (-40., 50., 3));
    }

    #[test]
    fn sizes_images() {
        let of = |text: &str, natural| Size::read(text).unwrap().of((200., 100.), natural);
        let photo = Some((40., 10.));
        assert_eq!(of("auto", photo), (40., 10.));
        assert_eq!(of("cover", photo), (400., 100.));
        assert_eq!(of("contain", photo), (200., 50.));
        assert_eq!(of("50%", photo), (100., 25.));
        assert_eq!(of("auto 50%", photo), (200., 50.));
        assert_eq!(of("20px 30px", photo), (20., 30.));
        assert_eq!(of("20px", None), (20., 100.));
        assert_eq!(of("cover", None), (200., 100.));
        assert!(Size::read("-1px").is_none());
        assert!(Size::read("big").is_none());
        assert!(Repeat::read("sometimes").is_none());
    }
}
