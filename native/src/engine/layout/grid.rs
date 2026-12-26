//! Grid tracks. Tracks are sized from their contents one axis at a time, and
//! each child is then laid out on its own inside its cells.
use std::rc::Rc;

use serde_json::Value;

use crate::engine::{
    css::color::parse_float,
    doc::Node,
    layout::{Boxed, Context, Space},
    Result,
};

#[derive(Clone, Copy, PartialEq)]
enum Track {
    Fixed(f32),
    Auto,
    Fraction(f32),
}

impl Track {
    fn parse(value: &Value) -> Result<Self> {
        let fraction = |s: &str| {
            let digits = s.strip_suffix("fr")?;
            let valid = digits.bytes().all(|b| b.is_ascii_digit() || b == b'.');
            let number = digits.ends_with(|c: char| c.is_ascii_digit());
            (valid && number && digits.matches('.').count() < 2).then(|| parse_float(digits))?
        };
        match value {
            Value::Number(n) => return Ok(Self::Fixed(n.as_f64().unwrap_or(0.) as f32)),
            Value::String(s) if s == "auto" => return Ok(Self::Auto),
            Value::String(s) => {
                if let Some(n) = fraction(s) {
                    return Ok(Self::Fraction(n));
                }
            }
            _ => {}
        }
        Err(format!("Invalid grid track: {value}"))
    }

    fn is_fixed(self) -> bool {
        matches!(self, Self::Fixed(_))
    }

    fn fraction(self) -> Option<f32> {
        match self {
            Self::Fraction(n) => Some(n),
            _ => None,
        }
    }
}

/// One axis: explicit tracks, extended by cycling through the implicit ones.
struct Axis {
    tracks: Vec<Track>,
    implicit: Vec<Track>,
    sizes: Vec<f32>,
    gap: f32,
}

impl Axis {
    fn new(node: &Node, keys: [&str; 3], fallback: &[Track]) -> Result<Self> {
        let [explicit, implicit, gap] = keys;
        let tracks = |key, fallback: &[Track]| match node.props.list(key) {
            [] => Ok(fallback.to_vec()),
            list => list.iter().map(Track::parse).collect::<Result<_>>(),
        };
        let props = &node.props;
        Ok(Self {
            tracks: tracks(explicit, fallback)?,
            implicit: tracks(implicit, &[Track::Auto])?,
            sizes: Vec::new(),
            gap: props.num(gap).or(props.num("gap")).unwrap_or(0.),
        })
    }

    fn extend(&mut self, count: usize) {
        while self.tracks.len() < count {
            let next = self.implicit[self.tracks.len() % self.implicit.len()];
            self.tracks.push(next);
        }
    }

    fn reset(&mut self) {
        let size = |track: &Track| match track {
            Track::Fixed(size) => *size,
            _ => 0.,
        };
        self.sizes = self.tracks.iter().map(size).collect();
    }

    fn gaps(&self) -> f32 {
        self.gap * self.sizes.len().saturating_sub(1) as f32
    }

    fn total(&self) -> f32 {
        self.sizes.iter().sum::<f32>() + self.gaps()
    }

    fn span(&self, (start, count): (usize, usize)) -> f32 {
        self.sizes[start..start + count].iter().sum::<f32>() + self.gap * (count - 1) as f32
    }

    fn offset(&self, start: usize) -> f32 {
        self.sizes[..start].iter().map(|size| size + self.gap).sum()
    }

    /// Share the leftover space between the `fr` tracks.
    fn fill(&mut self, space: f32) {
        let total: f32 = self.tracks.iter().filter_map(|t| t.fraction()).sum();
        if total <= 0. {
            return;
        }
        let sized = self.tracks.iter().zip(&self.sizes);
        let used: f32 = sized
            .filter(|(track, _)| track.fraction().is_none())
            .map(|(_, size)| size)
            .sum();
        let unit = (space - used - self.gaps()).max(0.) / total;
        for (track, size) in self.tracks.iter().zip(&mut self.sizes) {
            if let Some(share) = track.fraction() {
                *size = unit * share;
            }
        }
    }

    /// Widen the flexible tracks under a spanning item until it fits.
    fn grow(&mut self, span: (usize, usize), size: f32) {
        let missing = size - self.span(span);
        let range = span.0..span.0 + span.1;
        let flexible = range
            .clone()
            .filter(|i| !self.tracks[*i].is_fixed())
            .count();
        if missing <= 0. || flexible == 0 {
            return;
        }
        for i in range {
            if !self.tracks[i].is_fixed() {
                self.sizes[i] += missing / flexible as f32;
            }
        }
    }
}

struct Item {
    node: Rc<Node>,
    column: (usize, usize),
    row: (usize, usize),
}

struct Grid {
    items: Vec<Item>,
    columns: Axis,
    rows: Axis,
}

fn place(node: &Node) -> Result<Grid> {
    let mut columns = Axis::new(
        node,
        ["columns", "autoColumns", "columnGap"],
        &[Track::Auto],
    )?;
    let mut rows = Axis::new(node, ["rows", "autoRows", "rowGap"], &[])?;
    let mut taken: Vec<Vec<bool>> = Vec::new();
    let mut items = Vec::with_capacity(node.children.len());

    for child in &node.children {
        let read = |key| match child.props.num(key) {
            Some(n) if n < 1. => Err("Grid placement values must be greater than 0.".to_string()),
            other => Ok(other.map(|n| n as usize)),
        };
        let (width, height) = (
            read("gridColumnSpan")?.unwrap_or(1),
            read("gridRowSpan")?.unwrap_or(1),
        );
        let column = read("gridColumnStart")?.map(|n| n - 1);
        let row = read("gridRowStart")?.map(|n| n - 1);
        if let Some(column) = column {
            columns.extend(column + width);
        }
        if let Some(row) = row {
            rows.extend(row + height);
        }

        let is_free = |r: usize, c: usize| {
            taken.iter().skip(r).take(height).all(|cells| {
                let mut cells = cells.iter().skip(c).take(width);
                cells.all(|cell| !cell)
            })
        };
        let (r, c) = match (row, column) {
            (Some(r), Some(c)) => {
                if !is_free(r, c) {
                    return Err("Grid items cannot overlap.".into());
                }
                (r, c)
            }
            (Some(r), None) => (r, (0..).find(|c| is_free(r, *c)).unwrap_or(0)),
            (None, Some(c)) => ((0..).find(|r| is_free(*r, c)).unwrap_or(0), c),
            (None, None) => {
                // Looking for a gap may add a column when a span needs one.
                columns.extend(width);
                let count = columns.tracks.len();
                let spots = (0..).flat_map(|r| (0..count).map(move |c| (r, c)));
                let mut spots = spots.filter(|(r, c)| is_free(*r, *c));
                spots.next().unwrap_or((0, 0))
            }
        };
        columns.extend(c + width);
        rows.extend(r + height);
        if taken.len() < r + height {
            taken.resize(r + height, Vec::new());
        }
        for cells in &mut taken[r..r + height] {
            if cells.len() < c + width {
                cells.resize(c + width, false);
            }
            cells[c..c + width].fill(true);
        }
        items.push(Item {
            node: child.clone(),
            column: (c, width),
            row: (r, height),
        });
    }
    Ok(Grid {
        items,
        columns,
        rows,
    })
}

const UNBOUNDED: Space = Space {
    width: None,
    height: None,
};

fn resolve(context: &mut Context, node: &Node, space: Space) -> Result<Grid> {
    let mut grid = place(node)?;
    let Grid {
        items,
        columns,
        rows,
    } = &mut grid;
    columns.reset();
    rows.reset();

    let fills = space.width.is_some() && columns.tracks.iter().any(|t| t.fraction().is_some());
    for item in items.iter().filter(|item| item.column.1 == 1) {
        let track = columns.tracks[item.column.0];
        if track.is_fixed() || (fills && track.fraction().is_some()) {
            continue;
        }
        let size = &mut columns.sizes[item.column.0];
        *size = size.max(context.size(&item.node, UNBOUNDED)?.0);
    }
    if let Some(width) = space.width {
        columns.fill(width);
    }
    for item in items.iter().filter(|item| item.column.1 > 1) {
        let (width, _) = context.size(&item.node, UNBOUNDED)?;
        columns.grow(item.column, width);
    }

    let mut height = |columns: &Axis, item: &Item| {
        let width = Some(columns.span(item.column));
        let space = Space {
            width,
            height: None,
        };
        context.size(&item.node, space).map(|size| size.1)
    };
    for item in items.iter().filter(|item| item.row.1 == 1) {
        if !rows.tracks[item.row.0].is_fixed() {
            let size = &mut rows.sizes[item.row.0];
            *size = size.max(height(columns, item)?);
        }
    }
    if let Some(height) = space.height {
        rows.fill(height);
    }
    for item in items.iter().filter(|item| item.row.1 > 1) {
        let height = height(columns, item)?;
        rows.grow(item.row, height);
    }
    Ok(grid)
}

pub fn size(context: &mut Context, node: &Node, space: Space) -> Result<(f32, f32)> {
    let grid = resolve(context, node, space)?;
    let limit = |size: f32, space: Option<f32>| space.map_or(size, |space| size.min(space));
    Ok((
        limit(grid.columns.total(), space.width),
        limit(grid.rows.total(), space.height),
    ))
}

/// Lay out the children in a grid whose content box is `space`.
pub fn children(context: &mut Context, node: &Node, space: Space) -> Result<Vec<Boxed>> {
    // When the box was sized from its contents, `fr` columns keep their
    // content widths rather than being shared out evenly.
    let natural = resolve(context, node, UNBOUNDED)?;
    let same = |size: f32, space: Option<f32>| space.is_some_and(|s| (size - s).abs() < 0.01);
    let grid =
        if same(natural.columns.total(), space.width) && same(natural.rows.total(), space.height) {
            natural
        } else {
            resolve(context, node, space)?
        };
    let boxes = grid.items.iter().map(|item| {
        let cell = Space {
            width: Some(grid.columns.span(item.column)),
            height: Some(grid.rows.span(item.row)),
        };
        let mut boxed = context.layout(&item.node, cell)?;
        boxed.x = grid.columns.offset(item.column.0);
        boxed.y = grid.rows.offset(item.row.0);
        Ok(boxed)
    });
    boxes.collect()
}
