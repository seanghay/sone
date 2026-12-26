//! Grid tracks, areas and placement as in CSS, for Taffy to lay out.
use serde_json::Value;
use taffy::{
    AlignItems, GridAutoFlow, GridPlacement, GridTemplateArea, GridTemplateAreas,
    GridTemplateComponent, GridTemplateRepetition, LengthPercentage, Line, MaxTrackSizingFunction,
    MinTrackSizingFunction, RepetitionCount, Style, TrackSizingFunction,
};

use crate::{
    css::{
        color::{split, words},
        length::Length,
    },
    doc::Props,
    error::Result,
    layout::style::{items, percentage},
};

/// Taffy would leave out any further tracks without a word.
const MAX_TRACKS: usize = 10_000;

pub type Component = GridTemplateComponent<String>;

#[derive(Clone, Copy)]
enum Breadth {
    Size(LengthPercentage),
    Fraction(f32),
    Auto,
    MinContent,
    MaxContent,
}

impl Breadth {
    fn size(length: Length) -> Option<LengthPercentage> {
        let negative = length.px < 0. && length.percent <= 0. || length.percent < 0.;
        (!negative).then(|| percentage(length))
    }

    fn parse(text: &str) -> Option<Self> {
        Some(match text.to_ascii_lowercase().as_str() {
            "auto" => Self::Auto,
            "min-content" => Self::MinContent,
            "max-content" => Self::MaxContent,
            other => match other.strip_suffix("fr") {
                Some(number) => {
                    let plain = number.bytes().all(|b| b.is_ascii_digit() || b == b'.');
                    Self::Fraction(number.parse().ok().filter(|_| plain)?)
                }
                // A number alone is only a length outside of a string.
                None if other.parse::<f32>().is_ok_and(|n| n != 0.) => return None,
                None => Self::Size(Self::size(Length::read(other)?)?),
            },
        })
    }

    fn min(self) -> Option<MinTrackSizingFunction> {
        Some(match self {
            Self::Size(size) => size.into(),
            Self::Fraction(_) => return None,
            Self::Auto => MinTrackSizingFunction::auto(),
            Self::MinContent => MinTrackSizingFunction::min_content(),
            Self::MaxContent => MinTrackSizingFunction::max_content(),
        })
    }

    fn max(self) -> MaxTrackSizingFunction {
        match self {
            Self::Size(size) => size.into(),
            Self::Fraction(share) => MaxTrackSizingFunction::fr(share),
            Self::Auto => MaxTrackSizingFunction::auto(),
            Self::MinContent => MaxTrackSizingFunction::min_content(),
            Self::MaxContent => MaxTrackSizingFunction::max_content(),
        }
    }
}

/// What is in the brackets of `name(…)`.
fn inside<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    let head = text.get(..name.len())?;
    let inner = text[name.len()..].strip_prefix('(')?.strip_suffix(')')?;
    head.eq_ignore_ascii_case(name).then_some(inner)
}

/// A track, and whether its size can be known before its contents are.
fn track(text: &str) -> Option<(TrackSizingFunction, bool)> {
    let is_size = |breadth| matches!(breadth, Breadth::Size(_));
    if let Some(inner) = inside(text, "minmax") {
        let [min, max] = split(inner, |c| c == ',')[..] else {
            return None;
        };
        let (min, max) = (Breadth::parse(min)?, Breadth::parse(max)?);
        let track = TrackSizingFunction {
            min: min.min()?,
            max: max.max(),
        };
        return Some((track, is_size(min) || is_size(max)));
    }
    if let Some(inner) = inside(text, "fit-content") {
        let limit = Length::read(inner)?;
        Breadth::size(limit)?;
        let max = match (limit.px, limit.percent) {
            (px, 0.) => MaxTrackSizingFunction::fit_content_px(px),
            (0., percent) => MaxTrackSizingFunction::fit_content_percent(percent),
            _ => MaxTrackSizingFunction::fit_content_calc(limit.handle()),
        };
        let min = MinTrackSizingFunction::auto();
        return Some((TrackSizingFunction { min, max }, false));
    }
    let breadth = Breadth::parse(text)?;
    // In CSS, wide content makes an `fr` track wider than its share. In Sone, as
    // in its rows and columns, nothing has a minimum unless it is given one.
    let min = breadth.min().unwrap_or(MinTrackSizingFunction::length(0.));
    let max = breadth.max();
    Some((TrackSizingFunction { min, max }, is_size(breadth)))
}

/// The tracks of one axis. `repeats` says whether `repeat()` is allowed.
fn tracks(props: &Props, key: &str, repeats: bool) -> Result<Vec<Component>> {
    let invalid = |value: &dyn std::fmt::Display| format!("Invalid grid track: {value}");
    let mut out = Vec::new();
    let (mut count, mut all_sized, mut fills) = (0, true, 0);
    for value in props.list(key) {
        let text = match value {
            Value::Number(n) => {
                let size = Breadth::size(Length::px(n.as_f64().unwrap_or(0.) as f32));
                let size = Breadth::Size(size.ok_or_else(|| invalid(value))?);
                let (min, max) = (size.min().ok_or_else(|| invalid(value))?, size.max());
                out.push(Component::Single(TrackSizingFunction { min, max }));
                count += 1;
                continue;
            }
            Value::String(text) => text,
            _ => return Err(invalid(value)),
        };
        let parts = words(text);
        if parts.is_empty() {
            return Err(invalid(value));
        }
        for part in parts {
            let quoted = || invalid(&format!("{part:?}"));
            let Some(inner) = inside(part, "repeat") else {
                let (track, sized) = track(part).ok_or_else(quoted)?;
                all_sized &= sized;
                count += 1;
                out.push(Component::Single(track));
                continue;
            };
            if !repeats {
                return Err(format!(
                    "{key} cannot have a repeat(), as it repeats itself."
                ));
            }
            let (times, list) = inner.split_once(',').ok_or_else(quoted)?;
            let times = match times.trim().to_ascii_lowercase().as_str() {
                "auto-fill" => RepetitionCount::AutoFill,
                "auto-fit" => RepetitionCount::AutoFit,
                number => {
                    let number = number.parse().ok().filter(|n: &u16| *n > 0);
                    RepetitionCount::Count(number.ok_or_else(quoted)?)
                }
            };
            let list = words(list).into_iter().map(track);
            let list = list.collect::<Option<Vec<_>>>().filter(|l| !l.is_empty());
            let list = list.ok_or_else(quoted)?;
            all_sized &= list.iter().all(|(_, sized)| *sized);
            count += match times {
                RepetitionCount::Count(times) => usize::from(times) * list.len(),
                _ => {
                    fills += 1;
                    list.len()
                }
            };
            out.push(Component::Repeat(GridTemplateRepetition {
                count: times,
                tracks: list.into_iter().map(|(track, _)| track).collect(),
                line_names: Vec::new(),
            }));
        }
    }
    if fills > 1 {
        return Err("A grid can only have one repeat(auto-fill) or repeat(auto-fit).".into());
    }
    if fills == 1 && !all_sized {
        return Err(
            "With repeat(auto-fill) or repeat(auto-fit), every track needs a size, as in \
                    minmax(100px, 1fr)."
                .into(),
        );
    }
    if count > MAX_TRACKS {
        return Err(format!(
            "A grid can have up to {MAX_TRACKS} columns and rows."
        ));
    }
    Ok(out)
}

fn repeats_to_fill(track: &Component) -> bool {
    use RepetitionCount::{AutoFill, AutoFit};
    matches!(track, Component::Repeat(repeat) if matches!(repeat.count, AutoFill | AutoFit))
}

/// Whether the number of tracks depends on the size of the grid.
pub fn repeats(tracks: &[Component]) -> bool {
    tracks.iter().any(repeats_to_fill)
}

pub fn repeat_once(tracks: &mut [Component]) {
    for track in tracks.iter_mut().filter(|track| repeats_to_fill(track)) {
        if let Component::Repeat(repeat) = track {
            repeat.count = RepetitionCount::Count(1);
        }
    }
}

fn single(props: &Props, key: &str) -> Result<Vec<TrackSizingFunction>> {
    let tracks = tracks(props, key, false)?.into_iter();
    let single = tracks.filter_map(|track| match track {
        Component::Single(track) => Some(track),
        Component::Repeat(_) => None,
    });
    Ok(single.collect())
}

/// `"head head", "side main"`: a name for each cell, or `.` for none.
fn areas(rows: &[Value]) -> Result<Option<GridTemplateAreas<String>>> {
    let rows: Vec<Vec<&str>> = rows
        .iter()
        .map(|row| words(row.as_str().unwrap_or_default()))
        .collect();
    let Some(width) = rows.first().map(Vec::len) else {
        return Ok(None);
    };
    if width == 0 || rows.iter().any(|row| row.len() != width) {
        return Err("Every row of a grid's areas needs the same number of columns.".into());
    }
    if width > MAX_TRACKS || rows.len() > MAX_TRACKS {
        return Err(format!(
            "A grid can have up to {MAX_TRACKS} columns and rows."
        ));
    }
    let mut areas: Vec<GridTemplateArea<String>> = Vec::new();
    for (r, row) in rows.iter().enumerate() {
        for (c, name) in row.iter().enumerate() {
            let (r, c) = (r as u16 + 1, c as u16 + 1);
            if name.bytes().all(|b| b == b'.') {
                continue;
            }
            match areas.iter_mut().find(|area| area.name == *name) {
                Some(area) => {
                    area.row_end = area.row_end.max(r + 1);
                    area.column_start = area.column_start.min(c);
                    area.column_end = area.column_end.max(c + 1);
                }
                None => areas.push(GridTemplateArea {
                    name: name.to_string(),
                    row_start: r,
                    row_end: r + 1,
                    column_start: c,
                    column_end: c + 1,
                }),
            }
        }
    }
    for area in &areas {
        let rows = &rows[usize::from(area.row_start) - 1..usize::from(area.row_end) - 1];
        let columns = usize::from(area.column_start) - 1..usize::from(area.column_end) - 1;
        let filled = |row: &Vec<&str>| row[columns.clone()].iter().all(|name| *name == area.name);
        if !rows.iter().all(filled) {
            return Err(format!("The grid area {:?} is not a rectangle.", area.name));
        }
    }
    Ok(Some(GridTemplateAreas {
        areas,
        row_count: rows.len() as u16,
        column_count: width as u16,
    }))
}

/// Add what only a grid has to the style of one.
pub fn container(props: &Props, style: &mut Style) -> Result<()> {
    style.grid_template_columns = tracks(props, "columns", true)?;
    style.grid_template_rows = tracks(props, "rows", true)?;
    style.grid_auto_columns = single(props, "autoColumns")?;
    style.grid_auto_rows = single(props, "autoRows")?;
    style.grid_template_areas = areas(props.list("areas"))?;
    style.grid_auto_flow = match props.str("autoFlow") {
        None | Some("row") => GridAutoFlow::Row,
        Some("column") => GridAutoFlow::Column,
        Some("dense" | "row dense") => GridAutoFlow::RowDense,
        Some("column dense") => GridAutoFlow::ColumnDense,
        Some(other) => return Err(format!("Invalid autoFlow {other:?}.")),
    };
    style.justify_items = match props.str("justifyItems") {
        None => AlignItems::STRETCH,
        Some(value) => items(value).ok_or_else(|| format!("Invalid justifyItems {value:?}."))?,
    };
    Ok(())
}

fn placement(props: &Props, start: &str, span: &str) -> Result<Option<Line<GridPlacement>>> {
    let read = |key| match props.num(key) {
        Some(n) if n < 1. => Err("Grid placement values must be greater than 0.".to_string()),
        Some(n) if n > MAX_TRACKS as f32 => Err(format!(
            "Grid placement values can be up to {MAX_TRACKS}, not {n}."
        )),
        Some(n) if n.fract() != 0. => Err("Grid placement values must be whole numbers.".into()),
        other => Ok(other.map(|n| n as u16)),
    };
    let (start, span) = (read(start)?, read(span)?);
    let end = GridPlacement::Span(span.unwrap_or(1));
    Ok(match start {
        Some(start) => Some(Line {
            start: GridPlacement::Line((start as i16).into()),
            end,
        }),
        None => span.map(|_| Line {
            start: GridPlacement::Auto,
            end,
        }),
    })
}

/// Place a child of a grid with these areas.
pub fn item(
    props: &Props,
    areas: Option<&GridTemplateAreas<String>>,
    style: &mut Style,
) -> Result<()> {
    if let Some(name) = props.str("gridArea") {
        let known = areas.map_or(&[][..], |areas| &areas.areas);
        let Some(area) = known.iter().find(|area| area.name == name) else {
            let names: Vec<_> = known.iter().map(|area| area.name.as_str()).collect();
            return Err(match names.is_empty() {
                true => format!("There is no grid area {name:?}: the grid has no areas."),
                false => format!("There is no grid area {name:?}, only {}.", names.join(", ")),
            });
        };
        let line = |at: u16| GridPlacement::Line((at as i16).into());
        style.grid_row = Line {
            start: line(area.row_start),
            end: line(area.row_end),
        };
        style.grid_column = Line {
            start: line(area.column_start),
            end: line(area.column_end),
        };
    }
    if let Some(column) = placement(props, "gridColumnStart", "gridColumnSpan")? {
        style.grid_column = column;
    }
    if let Some(row) = placement(props, "gridRowStart", "gridRowSpan")? {
        style.grid_row = row;
    }
    if let Some(value) = props.str("justifySelf").filter(|value| *value != "auto") {
        let value = items(value).ok_or_else(|| format!("Invalid justifySelf {value:?}."))?;
        style.justify_self = Some(value);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn style(props: Value) -> Result<Style> {
        let mut style = Style::default();
        container(&Props::new(Some(props)), &mut style)?;
        Ok(style)
    }

    fn error(props: Value) -> String {
        style(props).err().unwrap_or_default()
    }

    #[test]
    fn tracks_are_written_as_in_css() {
        let read = |text: &str| track(text).map(|(track, _)| track);
        let size = |px| LengthPercentage::length(px);
        let px = |min, max| TrackSizingFunction { min, max };
        assert_eq!(
            read("120px"),
            Some(px(size(120.).into(), size(120.).into()))
        );
        assert_eq!(read("1in"), read("96px"));
        assert_eq!(
            read("MINMAX(10px, 2FR)"),
            Some(px(size(10.).into(), MaxTrackSizingFunction::fr(2.)))
        );
        // Equal shares, however wide the content is.
        assert_eq!(read("1fr"), read("minmax(0, 1fr)"));
        assert_ne!(read("1fr"), read("minmax(auto, 1fr)"));
        for wrong in [
            "",
            "12",
            "-5px",
            "-1fr",
            "fr",
            "1efr",
            "infinityfr",
            "minmax(10px)",
            "auto auto",
            "minmax(1fr, 10px)",
            "minmax(1px, 2px, 3px)",
            "fit-content(auto)",
            "fit-content(-1px)",
            "minmax(10px, minmax(1px, 2px))",
            "wide",
            "minmax",
            "minmax(",
            "é",
            "minmaé(1px, 2px)",
        ] {
            assert_eq!(read(wrong), None, "{wrong:?}");
        }
    }

    #[test]
    fn repeats_and_lists_can_be_mixed() {
        let columns =
            |value: Value| style(json!({ "columns": value })).map(|s| s.grid_template_columns);
        assert_eq!(columns(json!([10, "1fr 20%"])).unwrap().len(), 3);
        assert_eq!(
            columns(json!(["10px repeat(3, 1fr auto) 5px"]))
                .unwrap()
                .len(),
            3
        );
        assert!(repeats(
            &columns(json!(["repeat(auto-fit, 40px)"])).unwrap()
        ));
        assert!(!repeats(&columns(json!(["repeat(4, 40px)"])).unwrap()));
        for wrong in [
            "repeat(0, 1px)",
            "repeat(2)",
            "repeat(2, )",
            "repeat(-1, 1px)",
            "repeat(2, repeat(2, 1px))",
        ] {
            assert!(
                columns(json!([wrong]))
                    .unwrap_err()
                    .contains("Invalid grid track"),
                "{wrong}"
            );
        }
    }

    #[test]
    fn what_cannot_be_laid_out_is_an_error() {
        assert!(error(json!({ "columns": ["repeat(auto-fill, 1fr)"] }))
            .contains("every track needs a size"));
        assert!(error(json!({ "columns": ["repeat(auto-fill, 9px) auto"] }))
            .contains("every track needs a size"));
        let twice = json!({ "rows": ["repeat(auto-fill, 9px) repeat(auto-fit, 9px)"] });
        assert!(error(twice).contains("only have one"));
        assert!(error(json!({ "columns": ["repeat(60000, 1px)"] })).contains("up to 10000"));
        assert!(error(json!({ "autoRows": ["repeat(2, 1px)"] })).contains("autoRows cannot have"));
        assert!(error(json!({ "autoFlow": "sideways" })).contains("autoFlow"));
        assert!(error(json!({ "justifyItems": "middle" })).contains("justifyItems"));
    }

    #[test]
    fn areas_are_rectangles() {
        let read = |rows: Value| style(json!({ "areas": rows })).map(|s| s.grid_template_areas);
        let found = read(json!(["head head", "side main", ". main"]))
            .unwrap()
            .unwrap();
        let at = |name: &str| {
            let area = found.areas.iter().find(|area| area.name == name).unwrap();
            (
                area.row_start,
                area.row_end,
                area.column_start,
                area.column_end,
            )
        };
        assert_eq!(at("head"), (1, 2, 1, 3));
        assert_eq!(at("main"), (2, 4, 2, 3));
        assert_eq!(found.areas.len(), 3);
        assert!(read(json!(["a a", "a"]))
            .unwrap_err()
            .contains("same number"));
        assert!(read(json!([""])).unwrap_err().contains("same number"));
        for bent in [
            json!(["a a", "a b"]),
            json!(["a b a"]),
            json!(["a b", "b a"]),
        ] {
            assert!(read(bent).unwrap_err().contains("not a rectangle"));
        }
        assert!(read(json!([])).unwrap().is_none());
    }
}
