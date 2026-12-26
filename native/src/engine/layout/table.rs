//! Table sizing: columns as wide as their widest cell, rows as tall as their
//! tallest, with cells spanning either.
use taffy::{Dimension, LengthPercentageAuto, NodeId, Position};

use crate::engine::{
    layout::{Space, Tree},
    Result,
};

/// A cell at its top left slot. Slots it merely spans are `Spanned`.
#[derive(Clone, Copy)]
struct Cell {
    id: NodeId,
    columns: usize,
    rows: usize,
}

#[derive(Clone, Copy)]
enum Slot {
    Empty,
    Cell(Cell),
    /// Covered by a cell that starts in this row.
    Beside,
    /// Covered by a cell that starts in an earlier row.
    Below,
}

pub struct Table {
    slots: Vec<Vec<Slot>>,
    pub widths: Vec<f32>,
    pub heights: Vec<f32>,
}

impl Table {
    fn cells(&self) -> Vec<(usize, usize, Cell)> {
        let rows = self.slots.iter().enumerate();
        rows.flat_map(|(r, row)| {
            row.iter()
                .enumerate()
                .filter_map(move |(c, slot)| match slot {
                    Slot::Cell(cell) => Some((r, c, *cell)),
                    _ => None,
                })
        })
        .collect()
    }

    fn slot(&self, row: usize, column: usize) -> Slot {
        let row = self.slots.get(row);
        row.and_then(|row| row.get(column))
            .copied()
            .unwrap_or(Slot::Empty)
    }

    /// Whether a cell covers the line below `row` at `column`.
    pub fn crosses_row(&self, row: usize, column: usize) -> bool {
        (0..=row).any(|r| match self.slot(r, column) {
            Slot::Cell(cell) => cell.rows > 1 && r + cell.rows - 1 > row,
            _ => false,
        })
    }

    /// Whether a cell covers the line right of `column` in `row`.
    pub fn crosses_column(&self, row: usize, column: usize) -> bool {
        (0..=column).any(|c| match self.slot(row, c) {
            Slot::Cell(cell) => cell.columns > 1 && c + cell.columns - 1 > column,
            _ => false,
        })
    }
}

fn slots(tree: &Tree, table: NodeId) -> (Vec<Vec<Slot>>, usize) {
    let rows = tree.node(table).children.len();
    let mut slots: Vec<Vec<Slot>> = vec![Vec::new(); rows];
    let mut width = 0;
    for r in 0..rows {
        let row = tree.child(table, r);
        let mut c = 0;
        for (index, node) in tree.node(row).children.iter().enumerate() {
            while !matches!(slots[r].get(c), None | Some(Slot::Empty)) {
                c += 1;
            }
            let span = |key| node.props.num(key).map_or(1, |n| n.max(1.) as usize);
            let cell = Cell {
                id: tree.child(row, index),
                columns: span("colspan"),
                rows: span("rowspan"),
            };
            for (below, slots) in slots[r..].iter_mut().take(cell.rows).enumerate() {
                if slots.len() < c + cell.columns {
                    slots.resize(c + cell.columns, Slot::Empty);
                }
                slots[c..c + cell.columns].fill(match below {
                    0 => Slot::Beside,
                    _ => Slot::Below,
                });
            }
            slots[r][c] = Slot::Cell(cell);
            c += cell.columns;
        }
        width = width.max(slots[r].len());
    }
    (slots, width)
}

/// Size the columns and rows, then style the cells to match.
pub fn layout(tree: &mut Tree, id: NodeId) -> Result<Table> {
    let (slots, columns) = slots(tree, id);
    let mut table = Table {
        widths: vec![0.; columns],
        heights: vec![0.; slots.len()],
        slots,
    };
    let cells = table.cells();
    let unbounded = Space {
        width: None,
        height: None,
    };

    let mut spanning = Vec::new();
    for (r, c, cell) in &cells {
        let (width, height) = tree.solve(cell.id, unbounded)?;
        if cell.columns == 1 {
            table.widths[*c] = table.widths[*c].max(width);
        } else {
            spanning.push((*c, cell.columns, width));
        }
        if cell.rows == 1 {
            table.heights[*r] = table.heights[*r].max(height);
        }
    }
    for (start, count, width) in spanning {
        let spanned = &mut table.widths[start..start + count];
        let missing = width - spanned.iter().sum::<f32>();
        if missing > 0. {
            for width in spanned {
                *width += missing / count as f32;
            }
        }
    }

    for (r, row) in table.slots.iter().enumerate() {
        // Width taken by cells that span rows. They are positioned absolutely,
        // so the next cell in the flow has to be pushed past them.
        let mut skipped = 0.;
        for (c, slot) in row.iter().enumerate() {
            let cell = match slot {
                Slot::Cell(cell) => cell,
                Slot::Below => {
                    skipped += table.widths[c];
                    continue;
                }
                _ => continue,
            };
            let width: f32 = table.widths[c..c + cell.columns].iter().sum();
            let margin = tree.node(cell.id).props.get("marginLeft");
            let margin = margin.and_then(|m| m.as_f64()).unwrap_or(0.) as f32;
            let height = table.heights[r];
            let below = &table.heights[r..(r + cell.rows).min(table.heights.len())];
            let tall: f32 = below.iter().sum();
            let left: f32 = table.widths[..c].iter().sum();
            tree.restyle(cell.id, |style| {
                if skipped > 0. {
                    style.margin.left = LengthPercentageAuto::length(margin + skipped);
                }
                style.min_size.width = LengthPercentageAuto::length(width);
                if cell.rows == 1 {
                    style.min_size.height = LengthPercentageAuto::length(height);
                    return;
                }
                style.position = Position::Absolute;
                style.inset.left = LengthPercentageAuto::length(left);
                style.inset.top = LengthPercentageAuto::length(0.);
                style.size.width = Dimension::length(width);
                style.size.height = Dimension::length(tall);
            });
            skipped = if cell.rows > 1 { width } else { 0. };
        }
    }
    Ok(table)
}
