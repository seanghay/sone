//! Box outlines: rounded corners with optional smoothing ("squircles"), and
//! cut corners.
use skia_safe::{path_builder::ArcSize, Path, PathBuilder, PathDirection, Rect};

use crate::engine::doc::Props;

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
        path.r_arc_to(
            (radius, radius),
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
    let mut radii = radii(props, width.min(height));
    let mut path = PathBuilder::new();
    if radii == [0.; 4] {
        path.add_rect(Rect::from_wh(width, height), None, None);
        return path.detach();
    }
    if may_cut && props.str("corner") == Some("cut") {
        let [tl, tr, br, bl] = radii;
        path.move_to((tl, 0.));
        for point in [
            (width - tr, 0.),
            (width, tr),
            (width, height - br),
            (width - br, height),
            (bl, height),
            (0., height - bl),
            (0., tl),
        ] {
            path.line_to(point);
        }
        path.close();
        return path.detach();
    }

    let smoothing = props.num("cornerSmoothing").unwrap_or(0.).clamp(0., 1.);
    let budgets = if radii == [radii[0]; 4] {
        [width.min(height) / 2.; 4]
    } else {
        budgets(&mut radii, width, height)
    };
    let corner = |i: usize| Corner::new(radii[i], smoothing, budgets[i]);
    let [tl, tr, br, bl] = [corner(0), corner(1), corner(2), corner(3)];
    path.move_to((width - tr.p, 0.));
    tr.draw(&mut path, (1., 0.), (0., 1.));
    path.line_to((width, height - br.p));
    br.draw(&mut path, (0., 1.), (-1., 0.));
    path.line_to((bl.p, height));
    bl.draw(&mut path, (-1., 0.), (0., -1.));
    path.line_to((0., tl.p));
    tl.draw(&mut path, (0., -1.), (1., 0.));
    path.close();
    path.detach()
}
