//! Box outlines: rounded corners with optional smoothing ("squircles"), and
//! cut corners.
use skia_safe::{path_builder::ArcSize, Path, PathBuilder, PathDirection, Rect};

use crate::doc::Props;

/// The curve of one corner, in the notation of Figma's corner smoothing.
#[derive(Clone, Copy, Default)]
struct Corner {
    radius: f32,
    a: f32,
    b: f32,
    c: f32,
    d: f32,
    /// Where the curve starts, measured from the corner.
    p: f32,
    arc: f32,
}

impl Corner {
    /// `budget` is the length of side available to this corner.
    fn new(radius: f32, smoothing: f32, budget: f32) -> Self {
        if radius <= 0. {
            return Self::default();
        }
        let mut p = (1. + smoothing) * radius;
        let sweep = 90. * (1. - smoothing);
        let arc = (sweep / 2.).to_radians().sin() * radius * 2f32.sqrt();
        let alpha = (90. - sweep) / 2.;
        let beta = (45. * smoothing).to_radians();
        let c = radius * (alpha / 2.).to_radians().tan() * beta.cos();
        let d = c * beta.tan();
        let mut b = (p - arc - c - d) / 3.;
        let mut a = 2. * b;
        if p > budget {
            let longest = budget - d - arc - c;
            b = b.min(longest - longest / 6.);
            a = longest - b;
            p = budget;
        }
        Self {
            radius,
            a,
            b,
            c,
            d,
            p,
            arc,
        }
    }

    /// Draw the corner, arriving along `u` and leaving along `v`.
    fn draw(&self, path: &mut PathBuilder, u: (f32, f32), v: (f32, f32)) {
        let Self {
            radius,
            a,
            b,
            c,
            d,
            arc,
            ..
        } = *self;
        if radius <= 0. {
            return;
        }
        let at = |along: f32, across: f32| (u.0 * along + v.0 * across, u.1 * along + v.1 * across);
        path.r_cubic_to(at(a, 0.), at(a + b, 0.), at(a + b + c, d));
        // Each axis can have a radius of its own, which scales `u` or `v`.
        let along = (u.0 + v.0).abs();
        let down = (u.1 + v.1).abs();
        path.r_arc_to(
            (radius * along, radius * down),
            0.,
            ArcSize::Small,
            PathDirection::CW,
            at(arc, arc),
        );
        path.r_cubic_to(at(d, c), at(d, b + c), at(d, a + b + c));
    }
}

/// Radii clockwise from the top left, from the 1, 2 or 4 value shorthand.
fn radii(props: &Props, limit: f32) -> [f32; 4] {
    let list = props.nums("cornerRadius");
    let at = |i: usize| list.get(i).map_or(0., |r| r.min(limit / 2.).max(0.));
    match list.len() {
        0 => [0.; 4],
        1 => [at(0); 4],
        2 => [at(0), at(1), at(0), at(1)],
        _ => [at(0), at(1), at(2), at(3)],
    }
}

/// Share each side between its two corners, the larger radius first.
fn budgets(radii: &mut [f32; 4], width: f32, height: f32) -> [f32; 4] {
    let mut budgets: [Option<f32>; 4] = [None; 4];
    // Ties keep the order Figma's algorithm visits corners in.
    let mut order = [0, 1, 3, 2];
    order.sort_by(|a, b| radii[*b].total_cmp(&radii[*a]));
    for corner in order {
        // Corners 0 and 1 share the top side, 1 and 2 the right one, and so on.
        let across = [(1, width), (0, width), (3, width), (2, width)][corner];
        let down = [(3, height), (2, height), (1, height), (0, height)][corner];
        let share = |(other, side): (usize, f32)| match budgets[other] {
            _ if radii[corner] == 0. && radii[other] == 0. => 0.,
            Some(used) => side - used,
            None => radii[corner] / (radii[corner] + radii[other]) * side,
        };
        let budget = share(across).min(share(down));
        budgets[corner] = Some(budget);
        radii[corner] = radii[corner].min(budget);
    }
    budgets.map(|b| b.unwrap_or(0.))
}

/// The outline of a `width` by `height` box at the origin.
pub fn outline(props: &Props, width: f32, height: f32, may_cut: bool) -> Path {
    grown(props, (width, height), Sides::default(), may_cut)
}

/// Amounts for the top, right, bottom and left.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Sides {
    pub top: f32,
    pub right: f32,
    pub bottom: f32,
    pub left: f32,
}

impl Sides {
    pub fn all(value: f32) -> Self {
        Self {
            top: value,
            right: value,
            bottom: value,
            left: value,
        }
    }

    pub fn map(self, change: impl Fn(f32) -> f32) -> Self {
        Self {
            top: change(self.top),
            right: change(self.right),
            bottom: change(self.bottom),
            left: change(self.left),
        }
    }
}

/// The outline of a box with its sides moved outwards by `by`, or inwards where
/// that is negative. The corners stay parallel, as those of CSS shadows and of
/// the inside of a border do.
pub fn grown(props: &Props, (width, height): (f32, f32), by: Sides, may_cut: bool) -> Path {
    let mut radii = radii(props, width.min(height));
    let mut path = PathBuilder::new();
    let left = -by.left;
    let top = -by.top;
    let (right, bottom) = (width + by.right, height + by.bottom);
    if right <= left || bottom <= top {
        return path.detach();
    }
    if radii == [0.; 4] {
        path.add_rect(Rect::new(left, top, right, bottom), None, None);
        return path.detach();
    }

    let smoothing = props.num("cornerSmoothing").unwrap_or(0.).clamp(0., 1.);
    let budgets = if radii == [radii[0]; 4] {
        [width.min(height) / 2.; 4]
    } else if may_cut && props.str("corner") == Some("cut") {
        [0.; 4]
    } else {
        budgets(&mut radii, width, height)
    };
    // Across and down, for the corners clockwise from the top left.
    let moved = [
        (by.left, by.top),
        (by.right, by.top),
        (by.right, by.bottom),
        (by.left, by.bottom),
    ];
    let grow = |radius: f32, by: f32| {
        if radius <= 0. {
            0.
        } else if by > radius {
            // A slightly rounded corner must not become a very round one.
            radius + by * (1. + (radius / by - 1.).powi(3))
        } else {
            (radius + by).max(0.)
        }
    };
    let corner = |i: usize| {
        let (x, y) = (grow(radii[i], moved[i].0), grow(radii[i], moved[i].1));
        if x <= 0. || y <= 0. {
            return (0., 0.);
        }
        (x, y)
    };
    let [tl, tr, br, bl] = [corner(0), corner(1), corner(2), corner(3)];

    if may_cut && props.str("corner") == Some("cut") {
        path.move_to((left + tl.0, top));
        for point in [
            (right - tr.0, top),
            (right, top + tr.1),
            (right, bottom - br.1),
            (right - br.0, bottom),
            (left + bl.0, bottom),
            (left, bottom - bl.1),
            (left, top + tl.1),
        ] {
            path.line_to(point);
        }
        path.close();
        return path.detach();
    }

    // The curve for the larger radius, and how much to squash it each way.
    let curve = |i: usize, (x, y): (f32, f32)| {
        let radius = x.max(y);
        let budget = budgets[i] + moved[i].0.max(moved[i].1);
        let shape = Corner::new(radius, smoothing, budget);
        let scale = |r: f32| if radius > 0. { r / radius } else { 1. };
        (shape, scale(x), scale(y))
    };
    let [(tl, tlx, tly), (tr, trx, tr_y), (br, brx, bry), (bl, blx, bly)] =
        [curve(0, tl), curve(1, tr), curve(2, br), curve(3, bl)];
    path.move_to((right - tr.p * trx, top));
    tr.draw(&mut path, (trx, 0.), (0., tr_y));
    path.line_to((right, bottom - br.p * bry));
    br.draw(&mut path, (0., bry), (-brx, 0.));
    path.line_to((left + bl.p * blx, bottom));
    bl.draw(&mut path, (-blx, 0.), (0., -bly));
    path.line_to((left, top + tl.p * tly));
    tl.draw(&mut path, (0., -tly), (tlx, 0.));
    path.close();
    path.detach()
}
