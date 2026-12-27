//! Box layout: Taffy for flexbox and grids, with Sone's own table sizing.
pub mod columns;
pub mod grid;
pub mod pages;
pub mod style;
pub mod table;

use std::{collections::HashMap, rc::Rc};

use taffy::{
    compute_cached_layout, compute_flexbox_layout, compute_grid_layout, compute_hidden_layout,
    compute_leaf_layout, compute_oof_layout, compute_root_layout, AlignItems, AvailableSpace,
    Cache, CacheTree, DetailedGridInfo, DetailedLayoutInfo, Dimension, Direction, Display,
    FlexDirection, Layout, LayoutContainingBlock, LayoutFlexboxContainer, LayoutGridContainer,
    LayoutInput, LayoutOutput, LayoutPartialTree, LengthPercentageAuto, MaybeResolve, NodeId,
    Overflow, Position, Rect, RunMode, Size, Style, TraversePartialTree, TraverseTree,
};

use crate::{
    css::length as calc,
    doc::{Columns, Kind, Node, Style as TextStyle, Text},
    error::Result,
    text::{self, fonts::Fonts, Flow, Inline},
};
use columns::{arrange, Room, Set};
use style::style;
use table::Table;

/// A laid out node. Positions are relative to the parent.
#[derive(Clone)]
pub struct Boxed {
    pub node: Rc<Node>,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    /// The right and bottom position, for metadata: see `trailing`.
    pub end: [f32; 2],
    pub border: Rect<f32>,
    pub padding: Rect<f32>,
    pub margin: Rect<f32>,
    pub children: Vec<Boxed>,
    pub text: Option<TextLayout>,
    pub table: Option<Rc<Table>>,
    /// Where the rows of a grid start and end.
    pub rows: Vec<(f32, f32)>,
    /// For part of a box that goes on in another column.
    pub slice: Option<Slice>,
}

/// Which part of a box another one is.
#[derive(Clone)]
pub struct Slice {
    /// How much of the box is above this part.
    pub before: f32,
    /// The box, without what is in it unless that cannot be divided.
    pub whole: Rc<Boxed>,
    /// Whether there is another part after this one.
    pub goes_on: bool,
}

#[derive(Clone)]
pub struct TextLayout {
    pub style: Rc<TextStyle>,
    pub flow: Flow,
}

/// Constraints on content size; `None` is unconstrained.
#[derive(Clone, Copy)]
pub struct Space {
    pub width: Option<f32>,
    pub height: Option<f32>,
}

/// State shared by every tree of one document: boxes among text are laid out as
/// trees of their own.
pub struct Context<'a> {
    pub fonts: &'a mut Fonts,
    /// Boxes among text, by the width there is for them.
    inline: HashMap<(*const Node, Option<u32>), Rc<Boxed>>,
    /// Boxes with columns that go on over several pages.
    pub rooms: HashMap<*const Node, Room>,
}

impl<'a> Context<'a> {
    pub fn new(fonts: &'a mut Fonts) -> Self {
        Self {
            fonts,
            inline: HashMap::new(),
            rooms: HashMap::new(),
        }
    }

    /// Lay out a box that is part of a line: as wide as its content, but no
    /// wider than the text may be.
    fn inline(&mut self, node: &Rc<Node>, width: Option<f32>, vertical: bool) -> Result<Inline> {
        let key = (Rc::as_ptr(node), width.map(f32::to_bits));
        if let Some(boxed) = self.inline.get(&key) {
            return Inline::new(boxed.clone(), vertical);
        }
        let relative = |key| node.props.length(key).is_some_and(|l| l.percent != 0.);
        let free = Space {
            width: width.filter(|_| relative("width")),
            height: None,
        };
        let mut boxed = self.layout(node, free)?;
        if let Some(width) = width {
            let margins = boxed.margin.left + boxed.margin.right;
            if boxed.width + margins > width && free.width.is_none() {
                let space = Space {
                    width: Some(width),
                    height: None,
                };
                boxed = self.layout(node, space)?;
            }
        }
        let boxed = Rc::new(boxed);
        self.inline.insert(key, boxed.clone());
        Inline::new(boxed, vertical)
    }

    /// Lay out `node`, stretched to `space` where it has no size of its own.
    pub fn layout(&mut self, node: &Rc<Node>, space: Space) -> Result<Boxed> {
        self.directed(node, space, Direction::Ltr)
    }

    /// The same for a whole document. Where only its content says how large it is,
    /// that is in whole pixels. How high it would be otherwise comes with it.
    pub fn document(&mut self, node: &Rc<Node>, space: Space) -> Result<(Boxed, f32)> {
        let mut root = self.layout(node, space)?;
        let exact = root.height;
        let text = node.kind.is_measured();
        if space.width.is_none() && node.props.length("width").is_none() {
            root.width = extent(root.width, text);
        }
        if space.height.is_none() && node.props.length("height").is_none() {
            root.height = extent(root.height, text);
        }
        Ok((root, exact))
    }

    fn directed(&mut self, node: &Rc<Node>, space: Space, direction: Direction) -> Result<Boxed> {
        let mut tree = Tree::new(self);
        let root = tree.add(node, direction)?;
        tree.solve(root, space)?;
        tree.finish(root)
    }

    /// What is in columns, below each other.
    fn strip(
        &mut self,
        columns: &Columns,
        width: Option<f32>,
        direction: Direction,
    ) -> Result<Rc<Boxed>> {
        let key = (Rc::as_ptr(&columns.strip), width.map(f32::to_bits));
        if let Some(boxed) = self.inline.get(&key) {
            return Ok(boxed.clone());
        }
        let space = Space {
            width,
            height: None,
        };
        let boxed = Rc::new(self.directed(&columns.strip, space, direction)?);
        self.inline.insert(key, boxed.clone());
        Ok(boxed)
    }

    /// Divide what is in columns over them, and say how wide each one is.
    fn columns(
        &mut self,
        node: &Rc<Node>,
        columns: &Columns,
        style: &Style,
        width: f32,
        room: Room,
    ) -> Result<(Rc<Boxed>, Vec<Set>, f32)> {
        let gap = style.gap.map(|gap| spacing(gap, width));
        let count = columns.count as f32;
        let each = ((width - gap.width * (count - 1.)) / count).max(1.);
        let strip = self.strip(columns, Some(each), style.direction)?;
        let room = self.rooms.get(&Rc::as_ptr(node)).copied().unwrap_or(room);
        let sets = arrange(&strip, columns.count, columns.balanced, room, gap.height);
        Ok((strip, sets, each + gap.width))
    }

    /// The size of a box with columns that has no size of its own.
    fn columns_size(
        &mut self,
        node: &Rc<Node>,
        columns: &Columns,
        style: &Style,
        available: Size<AvailableSpace>,
        known: Size<Option<f32>>,
    ) -> Result<(f32, f32)> {
        let count = columns.count as f32;
        let gap = |width: Option<f32>| spacing(style.gap.width, width.unwrap_or(0.)) * (count - 1.);
        let width = match available.width {
            // Heights can depend on it, as that of a photo as wide as a column.
            _ if known.width.is_some() => known.width.unwrap_or(0.),
            AvailableSpace::MinContent => {
                let mut tree = Tree::new(self);
                let root = tree.add(&columns.strip, style.direction)?;
                tree.narrowest(root)? * count + gap(None)
            }
            available => {
                let limit = available.into_option();
                let natural = self.strip(columns, None, style.direction)?.width;
                let natural = natural * count + gap(limit);
                limit.map_or(natural, |limit| natural.min(limit))
            }
        };
        let room = known.height.map_or(Room::Free, Room::Fixed);
        let (_, sets, _) = self.columns(node, columns, style, width, room)?;
        Ok((width, columns::height(&sets)))
    }
}

fn spacing(gap: taffy::LengthPercentage, basis: f32) -> f32 {
    let gap = LengthPercentageAuto::from(gap);
    gap.resolve_to_option(basis, calc::resolve).unwrap_or(0.)
}

struct Entry {
    node: Rc<Node>,
    style: Style,
    /// Document children.
    children: Vec<NodeId>,
    /// Layout children: `display: contents` nodes replaced by their own.
    items: Vec<NodeId>,
    cache: Cache,
    /// Margins temporarily added to the maximum width; see `capped_row`.
    raised: f32,
    layout: Layout,
    table: Option<Rc<Table>>,
    grid: DetailedLayoutInfo<String>,
    /// The width of a grid that was sized by its contents.
    natural: Option<f32>,
}

pub struct Tree<'c, 'f> {
    context: &'c mut Context<'f>,
    nodes: Vec<Entry>,
    /// Inner width of each container being laid out, innermost last.
    widths: Vec<Option<f32>>,
    /// Whether the node to size next is in a cell of a grid.
    in_cell: bool,
    /// Taffy cannot return errors, so the first one waits here.
    error: Option<String>,
}

impl<'c, 'f> Tree<'c, 'f> {
    fn new(context: &'c mut Context<'f>) -> Self {
        Self {
            context,
            nodes: Vec::new(),
            widths: Vec::new(),
            in_cell: false,
            error: None,
        }
    }

    fn add(&mut self, node: &Rc<Node>, inherited: Direction) -> Result<NodeId> {
        let props = &node.props;
        let mut style = style(props, inherited);
        if node.kind == Kind::Text {
            // Its size is that of the lines, without the padding and border.
            style.box_sizing = taffy::BoxSizing::ContentBox;
        }
        if node.kind == Kind::Path {
            if let [left, top, right, bottom] = props.nums("bounds")[..] {
                let scale = props.num("scalePath").unwrap_or(1.);
                if props.get("width").is_none() {
                    style.size.width = Dimension::length((right - left) * scale);
                }
                if props.get("height").is_none() {
                    style.size.height = Dimension::length((bottom - top) * scale);
                }
            }
        }
        if node.kind == Kind::Photo {
            // Taffy applies it before the smallest and largest size, and so
            // reserves room that is not used. See `leaf`.
            style.aspect_ratio = None;
        }
        if node.kind == Kind::Grid {
            grid::container(props, &mut style)?;
        }
        let direction = style.direction;
        let id = NodeId::from(self.nodes.len());
        self.nodes.push(Entry {
            node: node.clone(),
            style,
            children: Vec::new(),
            items: Vec::new(),
            cache: Cache::new(),
            raised: 0.,
            layout: Layout::default(),
            table: None,
            grid: DetailedLayoutInfo::None,
            natural: None,
        });
        let (mut children, mut items) = (Vec::new(), Vec::new());
        for child in &node.children {
            let child_id = self.add(child, direction)?;
            children.push(child_id);
            if child.props.str("display") == Some("contents") {
                items.extend_from_slice(&self.entry(child_id).items);
            } else {
                items.push(child_id);
            }
        }
        if node.kind == Kind::Grid {
            let areas = self.entry_mut(id).style.grid_template_areas.take();
            for item in &items {
                let entry = self.entry_mut(*item);
                grid::item(&entry.node.props, areas.as_ref(), &mut entry.style)?;
            }
            self.entry_mut(id).style.grid_template_areas = areas;
        }
        let parent = &self.entry(id).style;
        let stretches = |items| [AlignItems::NORMAL, AlignItems::STRETCH].contains(&items);
        let is_row = matches!(
            parent.flex_direction,
            FlexDirection::Row | FlexDirection::RowReverse
        );
        let is_grid = node.kind == Kind::Grid;
        let lines = stretches(parent.align_items);
        let cells = is_grid && stretches(parent.justify_items);
        for item in &items {
            let Entry { node, style, .. } = self.entry_mut(*item);
            if node.kind != Kind::Photo {
                continue;
            }
            // Its shape gives it this side, so it is not stretched.
            let size = style.size.map(|side| side.is_auto());
            let across = if is_grid || is_row {
                size.height
            } else {
                size.width
            };
            if lines && across && style.align_self.is_none() {
                style.align_self = Some(AlignItems::FLEX_START);
            }
            if cells && size.width && style.justify_self.is_none() {
                style.justify_self = Some(AlignItems::START);
            }
        }
        let entry = self.entry_mut(id);
        entry.children = children;
        entry.items = items;
        if node.kind == Kind::Table {
            let table = table::layout(self, id)?;
            self.entry_mut(id).table = Some(Rc::new(table));
        }
        Ok(id)
    }

    fn entry(&self, id: NodeId) -> &Entry {
        &self.nodes[usize::from(id)]
    }

    fn entry_mut(&mut self, id: NodeId) -> &mut Entry {
        &mut self.nodes[usize::from(id)]
    }

    pub fn child(&self, id: NodeId, index: usize) -> NodeId {
        self.entry(id).children[index]
    }

    pub fn node(&self, id: NodeId) -> &Rc<Node> {
        &self.entry(id).node
    }

    /// Edit a node's style after it may already have been measured.
    pub fn restyle(&mut self, id: NodeId, edit: impl FnOnce(&mut Style)) {
        let entry = self.entry_mut(id);
        edit(&mut entry.style);
        entry.cache.clear();
    }

    /// Lay out the tree under `root` and return its size.
    pub fn solve(&mut self, root: NodeId, space: Space) -> Result<(f32, f32)> {
        let style = &self.entry(root).style;
        let auto = style.size.map(|size| size.is_auto());
        let own = style.size;
        // A root without a size of its own fills the space it is given, unless it
        // has a maximum, which it then fits its content into.
        let capped = style.max_size.map(|size| !size.is_auto());
        let fill = |space: Option<f32>, before: Option<f32>, after: Option<f32>| {
            space.map(|s| Dimension::length(s - before.unwrap_or(0.) - after.unwrap_or(0.)))
        };
        let margin = style
            .margin
            .map(|m| m.resolve_to_option(space.width.unwrap_or(0.), calc::resolve));
        let inset = |a: taffy::LengthPercentage, b: taffy::LengthPercentage| {
            let basis = space.width.unwrap_or(0.);
            let resolve = |v| {
                taffy::LengthPercentageAuto::from(v)
                    .resolve_to_option(basis, calc::resolve)
                    .unwrap_or(0.)
            };
            resolve(a) + resolve(b)
        };
        let content_box = style.box_sizing == taffy::BoxSizing::ContentBox;
        let extra = if content_box {
            Size {
                width: inset(style.padding.left, style.padding.right)
                    + inset(style.border.left, style.border.right),
                height: inset(style.padding.top, style.padding.bottom)
                    + inset(style.border.top, style.border.bottom),
            }
        } else {
            Size::ZERO
        };
        let width = fill(
            space.width.map(|w| w - extra.width),
            margin.left,
            margin.right,
        );
        let height = fill(
            space.height.map(|h| h - extra.height),
            margin.top,
            margin.bottom,
        );
        self.restyle(root, |style| {
            if let (true, false, Some(width)) = (auto.width, capped.width, width) {
                style.size.width = width;
            }
            if let (true, false, Some(height)) = (auto.height, capped.height, height) {
                style.size.height = height;
            }
        });
        let available = Size {
            width: space.width.into(),
            height: space.height.into(),
        };
        let saved = std::mem::take(&mut self.widths);
        compute_root_layout(self, root, available);
        self.widths = saved;
        self.restyle(root, |style| style.size = own);
        if let Some(error) = self.error.take() {
            return Err(error);
        }
        let Size { width, height } = self.entry(root).layout.size;
        Ok((width, height))
    }

    /// The width of a node that wraps wherever it can.
    fn narrowest(&mut self, root: NodeId) -> Result<f32> {
        let available = Size {
            width: AvailableSpace::MinContent,
            height: AvailableSpace::MaxContent,
        };
        compute_root_layout(self, root, available);
        match self.error.take() {
            Some(error) => Err(error),
            None => Ok(self.entry(root).layout.size.width.ceil()),
        }
    }

    /// Turn the solved tree into positioned boxes.
    fn finish(&mut self, root: NodeId) -> Result<Boxed> {
        let origin = (0., 0.);
        let size = self.entry(root).layout.size;
        self.boxed(
            root,
            Place {
                parent: origin,
                block: origin,
                size,
                reversed: (false, false),
            },
        )
    }

    fn boxed(&mut self, id: NodeId, place: Place) -> Result<Boxed> {
        let entry = self.entry(id);
        let node = entry.node.clone();
        let contents = node.props.str("display") == Some("contents");
        let layout = if contents {
            Layout::default()
        } else {
            entry.layout
        };
        // Out-of-flow boxes are placed from their containing block, which may
        // be further up than the parent.
        let from = match entry.style.position {
            Position::Absolute => place.block,
            _ => place.parent,
        };
        let at = (
            f64::from(layout.location.x) + from.0,
            f64::from(layout.location.y) + from.1,
        );
        let (left, top) = (at.0 - place.parent.0, at.1 - place.parent.1);
        let positioned = entry.style.position != Position::Static;
        let hidden = entry.style.display == Display::None;
        // As in Yoga, automatic margins are reported as zero.
        let set = |margin: f32, style: taffy::LengthPercentageAuto| {
            if style.is_auto() {
                0.
            } else {
                margin
            }
        };
        let margins = &entry.style.margin;
        let margin = Rect {
            left: set(layout.margin.left, margins.left),
            right: set(layout.margin.right, margins.right),
            top: set(layout.margin.top, margins.top),
            bottom: set(layout.margin.bottom, margins.bottom),
        };
        let trailing = trailing(&entry.style, layout, place, (left, top));
        let children = entry.children.clone();
        let table = self.entry_mut(id).table.take();
        let rows = match &self.entry(id).grid {
            DetailedLayoutInfo::Grid(grid) => {
                let rows = grid.rows.positions.iter();
                rows.map(|row| (row.start, row.end)).collect()
            }
            _ => Vec::new(),
        };
        let size = layout.size;
        let content = Space {
            width: Some(
                size.width
                    - layout.border.horizontal_axis_sum()
                    - layout.padding.horizontal_axis_sum(),
            ),
            height: Some(
                size.height
                    - layout.border.vertical_axis_sum()
                    - layout.padding.vertical_axis_sum(),
            ),
        };
        let mut boxed = Boxed {
            x: left as f32,
            y: top as f32,
            width: size.width,
            height: size.height,
            end: [trailing.0 as f32, trailing.1 as f32],
            border: layout.border,
            padding: layout.padding,
            margin,
            children: Vec::with_capacity(children.len()),
            text: None,
            table,
            rows,
            slice: None,
            node: node.clone(),
        };
        if let (Some(columns), false) = (&node.columns, hidden) {
            let style = self.entry(id).style.clone();
            let (width, height) = (content.width.unwrap_or(0.), content.height);
            let room = height.map_or(Room::Free, Room::Fixed);
            let placed = self.context.columns(&node, columns, &style, width, room)?;
            let (strip, sets, step) = placed;
            let left = layout.border.left + layout.padding.left;
            let top = layout.border.top + layout.padding.top;
            for (index, mut child) in columns::place((*strip).clone(), &sets) {
                let index = match style.direction {
                    Direction::Rtl => columns.count - 1 - index,
                    Direction::Ltr => index,
                };
                child.x += left + index as f32 * step;
                child.y += top;
                boxed.children.push(child);
            }
        }
        match &node.text {
            _ if hidden => {}
            Some(text) => {
                boxed.text = Some(fit(self.context, text, content, true, false)?);
                if text.options.hangs {
                    boxed.y -= text::baseline(&boxed).unwrap_or(0.);
                }
            }
            None => {
                let inner = Place {
                    parent: if contents { place.parent } else { at },
                    block: if positioned && !contents {
                        at
                    } else {
                        place.block
                    },
                    size: if contents { place.size } else { size },
                    reversed: reversed(&self.entry(id).style),
                };
                for child in children {
                    boxed.children.push(self.boxed(child, inner)?);
                }
            }
        }
        Ok(boxed)
    }

    fn leaf(&mut self, id: NodeId, inputs: LayoutInput) -> LayoutOutput {
        let Self {
            context,
            nodes,
            error,
            ..
        } = self;
        let Entry { node, style, .. } = &nodes[usize::from(id)];
        let (given, parent) = (inputs.known_dimensions, inputs.parent_size);
        compute_leaf_layout(inputs, style, calc::resolve, |known, available| {
            let is_known = |given: Option<f32>, side: Dimension, basis: Option<f32>| {
                given.is_some() || side.maybe_resolve(basis, calc::resolve).is_some()
            };
            if let (Kind::Photo, Some(ratio)) = (node.kind, node.props.num("aspectRatio")) {
                let basis = parent.width.unwrap_or(0.);
                let around = |a, b| spacing(a, basis) + spacing(b, basis);
                let (padding, border) = (&style.padding, &style.border);
                let x = around(padding.left, padding.right) + around(border.left, border.right);
                let y = around(padding.top, padding.bottom) + around(border.top, border.bottom);
                // What is available is already what the photo has, within its
                // smallest and largest size.
                let width = available.width.into_option();
                let width = width.filter(|_| is_known(given.width, style.size.width, parent.width));
                let height = available.height.into_option();
                let height =
                    height.filter(|_| is_known(given.height, style.size.height, parent.height));
                return Size {
                    width: width.or(height.map(|h| (h + y) * ratio - x)).unwrap_or(0.),
                    height: height.or(width.map(|w| (w + x) / ratio - y)).unwrap_or(0.),
                };
            }
            if let Some(columns) = &node.columns {
                let width = available.width.into_option();
                let known = Size {
                    width: width.filter(|_| is_known(given.width, style.size.width, parent.width)),
                    height: known.height.and(available.height.into_option()),
                };
                let size = context.columns_size(node, columns, style, available, known);
                let (width, height) = size.unwrap_or_else(|message| {
                    error.get_or_insert(message);
                    (0., 0.)
                });
                return Size { width, height };
            }
            // Known dimensions include padding and border. The available
            // space already reflects them, as content size.
            let space = Space {
                width: available.width.into_option(),
                height: available.height.into_option(),
            };
            let narrow = available.width == AvailableSpace::MinContent;
            let fixed = |text: &Text| match text.options.is_turned() {
                true => known.width.is_some(),
                false => known.height.is_some(),
            };
            let result = match &node.text {
                Some(text) => fit(context, text, space, fixed(text), narrow)
                    .map(|layout| layout.size(text, space)),
                None => Ok((0., 0.)),
            };
            let (width, height) = result.unwrap_or_else(|message| {
                error.get_or_insert(message);
                (0., 0.)
            });
            Size { width, height }
        })
    }
}

/// Where a node's coordinates start: its parent, and its containing block.
#[derive(Clone, Copy)]
struct Place {
    parent: (f64, f64),
    block: (f64, f64),
    size: Size<f32>,
    /// Whether the parent places children from its right and bottom edges.
    reversed: (bool, bool),
}

fn reversed(style: &Style) -> (bool, bool) {
    let rtl = style.direction == Direction::Rtl;
    match style.flex_direction {
        FlexDirection::Row => (rtl, false),
        FlexDirection::RowReverse => (!rtl, false),
        FlexDirection::Column => (rtl, false),
        FlexDirection::ColumnReverse => (rtl, true),
    }
}

/// The right and bottom `position` reported in metadata. As in Yoga, it is the
/// distance to the parent's edge only where children are placed from that edge.
/// Elsewhere it is the node's own margin and offset.
fn trailing(style: &Style, layout: Layout, place: Place, at: (f64, f64)) -> (f64, f64) {
    let size = place.size;
    let one = |reversed, margin: f32, start, end: taffy::LengthPercentageAuto, basis, at, own| {
        if reversed {
            return f64::from(basis) - at - f64::from(own);
        }
        let resolve = |v: taffy::LengthPercentageAuto| v.resolve_to_option(basis, calc::resolve);
        let offset = resolve(start).or_else(|| resolve(end).map(|v| -v));
        f64::from(margin + offset.unwrap_or(0.))
    };
    (
        one(
            place.reversed.0,
            layout.margin.right,
            style.inset.left,
            style.inset.right,
            size.width,
            at.0,
            layout.size.width,
        ),
        one(
            place.reversed.1,
            layout.margin.bottom,
            style.inset.top,
            style.inset.bottom,
            size.height,
            at.1,
            layout.size.height,
        ),
    )
}

/// A size in whole pixels. Text is never rounded down, which could cut it off.
fn extent(size: f32, text: bool) -> f32 {
    const EPSILON: f32 = 0.0001;
    match text {
        true => (size - EPSILON).ceil(),
        false => (size + 0.5 + EPSILON).floor(),
    }
}

impl TextLayout {
    /// Whether the lines run from top to bottom.
    pub fn is_turned(&self, node: &Node) -> bool {
        let text = node.text.as_ref();
        text.is_some_and(|text| text.options.is_turned())
    }

    /// Content size, turned on its side with the text.
    fn size(&self, text: &Text, space: Space) -> (f32, f32) {
        let turned = text.options.is_turned();
        let limit = if turned { None } else { space.width };
        let (width, height) = self.flow.size();
        let width = limit.map_or(width, |limit| width.min(limit));
        if turned {
            (height, width)
        } else {
            (width, height)
        }
    }
}

/// Lay out text in `space`, resizing it when autofit asks for that. `fixed`
/// says the room for lines is imposed rather than merely available: the height,
/// or the width if the text is turned. `narrow` asks
/// for lines of one word.
fn fit(
    context: &mut Context,
    text: &Text,
    space: Space,
    fixed: bool,
    narrow: bool,
) -> Result<TextLayout> {
    let options = &text.options;
    let turned = options.is_turned();
    let (along, across) = match turned {
        true => (space.height, space.width),
        false => (space.width, space.height),
    };
    let wrap = match along {
        Some(wrap) => wrap,
        None if narrow && !turned => text::WORDS,
        None => f32::NAN,
    };
    let own = &text.style.font;
    let inline = text.spans.iter().filter_map(|span| span.inline.as_ref());
    let vertical = options.vertical.is_some();
    // Boxes are upright in vertical lines.
    let available = if vertical { across } else { along };
    let boxes = inline
        .map(|node| context.inline(node, available, vertical))
        .collect::<Result<Vec<_>>>()?;
    let fonts = &mut *context.fonts;
    let mut at = |size: f32, scale: f32| -> Result<TextLayout> {
        let style = if (size, scale) == (own.size, own.scale) {
            text.style.clone()
        } else {
            Rc::new(text.style.resized(size, scale))
        };
        Ok(TextLayout {
            flow: text::layout(fonts, text, &style, scale / own.scale, wrap, &boxes)?,
            style,
        })
    };
    let Some(autofit) = options.autofit else {
        return at(own.size, own.scale);
    };
    let size = autofit.clamp(own.size);
    let natural = at(size, own.scale)?;
    let limit = match (options.nowrap, along, across) {
        (true, Some(width), _) => width,
        (false, _, Some(height)) if fixed => height,
        _ => return Ok(natural),
    };
    let measure = |layout: &TextLayout| {
        let (width, height) = layout.flow.size();
        if options.nowrap {
            width
        } else {
            height
        }
    };
    // Text cut to one line always fits, so size it by all of its words. A line
    // limit does the same once there is a limit to cut at instead.
    let whole = options.nowrap || autofit.min.is_some() || autofit.min_scale.is_some();
    let cut = |layout: &TextLayout| whole && layout.flow.paragraphs.iter().any(|p| p.truncated);
    // The box was sized around the text, so there is nothing to fit.
    if (measure(&natural) - limit).abs() < 0.01 && !cut(&natural) {
        return Ok(natural);
    }

    let fits = |layout: &TextLayout| measure(layout) <= limit + 0.01 && !cut(layout);
    let (mut high, mut scale, mut best) = (size, own.scale, None);
    if fits(&natural) {
        high = 200f32.max(size);
        if let Some(max) = autofit.max {
            let largest = at(max, scale)?;
            if fits(&largest) {
                return Ok(largest);
            }
            high = max;
        }
    } else if let Some(min) = autofit.min_scale.filter(|min| *min < scale) {
        // Text that has to shrink is condensed first, so it shrinks less.
        scale = min;
        best = Some(at(size, scale)?).filter(fits);
    }
    if best.is_none() {
        let mut low = autofit.min.unwrap_or(1.);
        while high - low > 1. {
            let middle = ((low + high) / 2.).floor();
            if middle <= low {
                break;
            }
            let layout = at(middle, scale)?;
            if fits(&layout) {
                low = middle;
                best = Some(layout);
            } else {
                high = middle;
            }
        }
    }
    let Some(mut best) = best else {
        return match autofit.min {
            Some(min) => at(min, scale),
            None => Ok(natural),
        };
    };
    // Condense no more than that size needs.
    let size = best.style.font.size;
    let mut wide = own.scale;
    while wide - scale > 0.005 {
        let middle = (scale + wide) / 2.;
        let layout = at(size, middle)?;
        if fits(&layout) {
            scale = middle;
            best = layout;
        } else {
            wide = middle;
        }
    }
    Ok(best)
}

pub struct Children<'a>(std::slice::Iter<'a, NodeId>);

impl Iterator for Children<'_> {
    type Item = NodeId;

    fn next(&mut self) -> Option<NodeId> {
        self.0.next().copied()
    }
}

impl TraversePartialTree for Tree<'_, '_> {
    type ChildIter<'a>
        = Children<'a>
    where
        Self: 'a;

    fn child_ids(&self, id: NodeId) -> Children<'_> {
        Children(self.entry(id).items.iter())
    }

    fn child_count(&self, id: NodeId) -> usize {
        self.entry(id).items.len()
    }

    fn get_child_id(&self, id: NodeId, index: usize) -> NodeId {
        self.entry(id).items[index]
    }
}

impl TraverseTree for Tree<'_, '_> {}

impl CacheTree for Tree<'_, '_> {
    fn cache_get(&self, id: NodeId, input: &LayoutInput) -> Option<LayoutOutput> {
        self.entry(id).cache.get(input)
    }

    fn cache_store(&mut self, id: NodeId, input: &LayoutInput, output: LayoutOutput) {
        self.entry_mut(id).cache.store(input, output);
    }

    fn cache_clear(&mut self, id: NodeId) {
        self.entry_mut(id).cache.clear();
    }
}

impl LayoutPartialTree for Tree<'_, '_> {
    type CoreContainerStyle<'a>
        = &'a Style
    where
        Self: 'a;
    type CustomIdent = String;

    fn get_core_container_style(&self, id: NodeId) -> &Style {
        &self.entry(id).style
    }

    fn set_unrounded_layout(&mut self, id: NodeId, layout: &Layout) {
        self.entry_mut(id).layout = *layout;
    }

    fn resolve_calc_value(&self, value: taffy::CalcHandle, basis: f32) -> f32 {
        calc::resolve(value, basis)
    }

    fn compute_child_layout(&mut self, id: NodeId, mut inputs: LayoutInput) -> LayoutOutput {
        if inputs.run_mode == RunMode::PerformHiddenLayout {
            return compute_hidden_layout(self, id);
        }
        let in_cell = std::mem::take(&mut self.in_cell);
        // CSS sizes a row's children at their unwrapped width and then shrinks
        // them. Sone has always limited them to the width of the row instead,
        // so a paragraph wraps before it squeezes its neighbours.
        // The node's own maximum width limits it in the same way.
        let style = &self.entry(id).style;
        let resolve = |v: taffy::LengthPercentageAuto| {
            v.resolve_to_option(inputs.parent_size.width.unwrap_or(0.), calc::resolve)
                .unwrap_or(0.)
        };
        let max = match style.max_size.width.expand() {
            taffy::ExpandedLengthPercentageAuto::Length(points) => {
                Some(points - self.entry(id).raised)
            }
            _ => None,
        };
        let max = max.map(|max| {
            let inset = match style.box_sizing {
                taffy::BoxSizing::ContentBox => {
                    resolve(style.padding.left.into())
                        + resolve(style.padding.right.into())
                        + resolve(style.border.left.into())
                        + resolve(style.border.right.into())
                }
                taffy::BoxSizing::BorderBox => 0.,
            };
            max + inset + resolve(style.margin.left) + resolve(style.margin.right)
        });
        let limit = match (self.widths.last().copied().flatten(), max) {
            (Some(limit), Some(max)) => Some(limit.min(max)),
            (limit, max) => limit.or(max),
        };
        if let (AvailableSpace::MaxContent, None, Some(limit)) = (
            inputs.available_space.width,
            inputs.known_dimensions.width,
            limit,
        ) {
            let margin = self.entry(id).style.margin;
            let margin = [margin.left, margin.right]
                .map(|m| m.resolve_to_option(limit, calc::resolve).unwrap_or(0.));
            let limit = (limit - margin[0] - margin[1]).max(0.);
            inputs.available_space.width = AvailableSpace::Definite(limit);
        }
        let mut output = compute_cached_layout(self, id, inputs, |tree, id, inputs| {
            let entry = tree.entry(id);
            if entry.style.display == Display::None {
                return compute_hidden_layout(tree, id);
            }
            let divided = entry.node.columns.is_some();
            let empty = entry.items.is_empty() && entry.node.kind != Kind::Grid;
            let mut output = if empty || divided {
                let output = tree.leaf(id, inputs);
                if divided && !empty && inputs.run_mode == RunMode::PerformLayout {
                    // Only what is placed apart from the columns is left.
                    let known_dimensions = output.size.map(Some);
                    let inputs = LayoutInput {
                        known_dimensions,
                        ..inputs
                    };
                    compute_flexbox_layout(tree, id, inputs)
                } else {
                    output
                }
            } else {
                tree.container(id, inputs)
            };
            if inputs.run_mode == RunMode::PerformLayout {
                compute_oof_layout(tree, id, &mut output);
            }
            output
        });
        if in_cell && inputs.run_mode == RunMode::ComputeSize {
            // Tracks of whole pixels keep the edges of what is in them sharp.
            // Widths round up, so that a line of text still fits.
            let text = self.entry(id).node.kind.is_measured();
            output.size.width = extent(output.size.width, true);
            output.size.height = extent(output.size.height, text);
        }
        self.in_cell = in_cell;
        output
    }
}

impl Tree<'_, '_> {
    /// Size a row whose items have both a maximum width and margins. Taffy
    /// applies the maximum to the item plus its margins there, which leaves
    /// the row too narrow, so the maximum is raised by the margins meanwhile.
    fn capped_row(&mut self, id: NodeId, inputs: LayoutInput) -> Option<LayoutOutput> {
        let mut capped = Vec::new();
        for index in 0..self.entry(id).items.len() {
            let item = self.entry(id).items[index];
            let style = &self.entry(item).style;
            let taffy::ExpandedLengthPercentageAuto::Length(max) = style.max_size.width.expand()
            else {
                continue;
            };
            let margin: f32 = [style.margin.left, style.margin.right]
                .iter()
                .map(|m| m.resolve_to_option(0., calc::resolve).unwrap_or(0.))
                .sum();
            if margin > 0. && style.size.width.is_auto() {
                capped.push((item, style.max_size.width, max, margin));
            }
        }
        if capped.is_empty() {
            return None;
        }
        for &(item, _, max, margin) in &capped {
            self.restyle(item, |style| {
                style.max_size.width = taffy::style_helpers::length(max + margin)
            });
            self.entry_mut(item).raised = margin;
        }
        let sizing = LayoutInput {
            run_mode: RunMode::ComputeSize,
            ..inputs
        };
        let output = compute_flexbox_layout(self, id, sizing);
        for (item, max, _, _) in capped {
            self.restyle(item, |style| style.max_size.width = max);
            self.entry_mut(item).raised = 0.;
        }
        Some(output)
    }

    fn grid(&mut self, id: NodeId, inputs: LayoutInput) -> LayoutOutput {
        // Percentages are shares of a minimum, if there is one. That should not
        // be the one of 0 that everything in Sone has.
        let style = &mut self.entry_mut(id).style;
        let min = style.min_size;
        let zero = LengthPercentageAuto::length(0.);
        let known = |size| {
            if size == zero {
                LengthPercentageAuto::auto()
            } else {
                size
            }
        };
        style.min_size = min.map(known);
        // Without a width, `repeat(auto-fill)` repeats once. The width that this
        // gives must not make it repeat more often when it comes to drawing.
        let free = style.size.width.is_auto()
            && style.min_size.width.is_auto()
            && style.max_size.width.is_auto();
        let columns = style.grid_template_columns.clone();
        let repeats = free && grid::repeats(&columns);
        let entry = self.entry_mut(id);
        if let (true, Some(width), Some(natural)) =
            (repeats, inputs.known_dimensions.width, entry.natural)
        {
            if (width - natural).abs() < 0.01 {
                grid::repeat_once(&mut entry.style.grid_template_columns);
            }
        }
        // Its tracks limit what is in it.
        self.widths.push(None);
        self.in_cell = true;
        let output = compute_grid_layout(self, id, inputs);
        self.in_cell = false;
        self.widths.pop();
        let entry = self.entry_mut(id);
        entry.style.min_size = min;
        entry.style.grid_template_columns = columns;
        if repeats && inputs.known_dimensions.width.is_none() {
            entry.natural = Some(output.size.width);
        }
        output
    }

    fn container(&mut self, id: NodeId, inputs: LayoutInput) -> LayoutOutput {
        if self.entry(id).node.kind == Kind::Grid {
            return self.grid(id, inputs);
        }
        let style = &self.entry(id).style;
        let row = matches!(
            style.flex_direction,
            FlexDirection::Row | FlexDirection::RowReverse
        );
        let resolve = |v| {
            taffy::LengthPercentageAuto::from(v)
                .resolve_to_option(inputs.parent_size.width.unwrap_or(0.), calc::resolve)
                .unwrap_or(0.)
        };
        let inset = resolve(style.padding.left)
            + resolve(style.padding.right)
            + resolve(style.border.left)
            + resolve(style.border.right);
        let basis = inputs.parent_size.width.unwrap_or(0.);
        let extra = match style.box_sizing {
            taffy::BoxSizing::ContentBox => inset,
            taffy::BoxSizing::BorderBox => 0.,
        };
        let own = |dimension: Option<f32>| dimension.map(|w| w + extra);
        let max = own(style.max_size.width.resolve_to_option(basis, calc::resolve));
        let definite = |d: Dimension| match d.expand() {
            taffy::ExpandedDimension::Length(points) => Some(points),
            taffy::ExpandedDimension::Percent(share) => inputs.parent_size.width.map(|w| w * share),
            _ => None,
        };
        let available = inputs.available_space.width.into_option();
        let outer = inputs
            .known_dimensions
            .width
            .or(own(definite(style.size.width)))
            .or(available)
            .map_or(max, |w| Some(max.map_or(w, |max| w.min(max))));
        let scrolls = row && style.overflow.x == Overflow::Scroll;
        let shrinks = row
            && self
                .entry(id)
                .items
                .iter()
                .any(|item| self.entry(*item).style.flex_shrink > 0.);

        // `flex: 1` means a basis of 0, but Yoga ignores the basis while the
        // container's own size is unknown and keeps using what it found then.
        // Items therefore share the remaining space, not all of it.
        let main = if row {
            outer
        } else {
            let height = definite_height(style, inputs.parent_size.height);
            let available = inputs.available_space.height.into_option();
            inputs.known_dimensions.height.or(height).or(available)
        };
        if main.is_none() {
            for index in 0..self.entry(id).items.len() {
                let item = self.entry(id).items[index];
                if !self.entry(item).style.flex_basis.is_auto() {
                    self.restyle(item, |style| style.flex_basis = Dimension::auto());
                }
            }
        }

        let inner = outer.filter(|_| !scrolls).map(|w| (w - inset).max(0.));
        self.widths.push(inner);
        let mut inputs = inputs;
        if row && inputs.known_dimensions.width.is_none() {
            if let Some(size) = self.capped_row(id, inputs) {
                if inputs.run_mode == RunMode::ComputeSize {
                    self.widths.pop();
                    return size;
                }
                inputs.known_dimensions.width = Some(size.size.width);
            }
        }
        let mut output = compute_flexbox_layout(self, id, inputs);
        self.widths.pop();

        // Children that shrink do so before the row is allowed to overflow.
        if let (true, None, Some(limit)) = (shrinks, inputs.known_dimensions.width, outer) {
            if inputs.run_mode == RunMode::ComputeSize && output.size.width > limit {
                output.size.width = limit;
            }
        }
        output
    }
}

fn definite_height(style: &Style, parent: Option<f32>) -> Option<f32> {
    let own = match style.size.height.expand() {
        taffy::ExpandedDimension::Length(points) => Some(points),
        taffy::ExpandedDimension::Percent(share) => parent.map(|h| h * share),
        _ => None,
    };
    own.or_else(|| match style.max_size.height.expand() {
        taffy::ExpandedLengthPercentageAuto::Length(points) => Some(points),
        taffy::ExpandedLengthPercentageAuto::Percent(share) => parent.map(|h| h * share),
        _ => None,
    })
}

impl LayoutContainingBlock for Tree<'_, '_> {
    type OofItemStyle<'a>
        = &'a Style
    where
        Self: 'a;

    fn get_oof_item_style(&self, id: NodeId) -> &Style {
        &self.entry(id).style
    }

    fn clear_hoisted_children(&mut self, _: NodeId) {}

    fn add_hoisted_children(&mut self, _: NodeId, _: &[NodeId]) {}

    fn get_detailed_layout_info(&self, id: NodeId) -> &DetailedLayoutInfo<String> {
        &self.entry(id).grid
    }
}

impl LayoutGridContainer for Tree<'_, '_> {
    type GridContainerStyle<'a>
        = &'a Style
    where
        Self: 'a;
    type GridItemStyle<'a>
        = &'a Style
    where
        Self: 'a;

    fn get_grid_container_style(&self, id: NodeId) -> &Style {
        &self.entry(id).style
    }

    fn get_grid_child_style(&self, id: NodeId) -> &Style {
        &self.entry(id).style
    }

    fn set_detailed_grid_info(&mut self, id: NodeId, grid: DetailedGridInfo<String>) {
        self.entry_mut(id).grid = DetailedLayoutInfo::Grid(Box::new(grid));
    }
}

impl LayoutFlexboxContainer for Tree<'_, '_> {
    type FlexboxContainerStyle<'a>
        = &'a Style
    where
        Self: 'a;
    type FlexboxItemStyle<'a>
        = &'a Style
    where
        Self: 'a;

    fn get_flexbox_container_style(&self, id: NodeId) -> &Style {
        &self.entry(id).style
    }

    fn get_flexbox_child_style(&self, id: NodeId) -> &Style {
        &self.entry(id).style
    }
}
