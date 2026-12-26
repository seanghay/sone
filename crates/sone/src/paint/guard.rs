//! A look at an SVG before it is parsed.
//!
//! An SVG can come from anyone. Skia reads and draws its elements by recursion,
//! so a file of nothing but opening tags would use up the stack. And elements can
//! refer to others that refer to more, so a file of one kilobyte can ask for
//! billions of shapes.
use std::collections::HashMap;

use crate::error::Result;

/// How deep elements may be, counting those referred to. Drawing programs stay
/// far below this.
const MAX_DEPTH: usize = 200;

/// How many elements may be drawn, unless the file has about as many itself.
const MAX_WORK: usize = 100_000;

#[derive(Default)]
struct Element<'a> {
    children: Vec<usize>,
    refers: Vec<&'a str>,
}

struct Guard<'a> {
    elements: Vec<Element<'a>>,
    ids: HashMap<&'a str, usize>,
    /// Elements drawn and levels below, for the elements looked at so far.
    known: Vec<Option<(usize, usize)>>,
    /// Those being looked at. Skia does not draw what refers to itself.
    open: Vec<bool>,
}

fn too_deep() -> String {
    format!("The SVG is nested too deeply. It may have {MAX_DEPTH} levels.")
}

/// Refuse SVGs that would take too long or too much memory.
pub fn check(markup: &str) -> Result<()> {
    let mut guard = Guard {
        elements: vec![Element::default()],
        ids: HashMap::new(),
        known: Vec::new(),
        open: Vec::new(),
    };
    guard.read(markup)?;
    let count = guard.elements.len();
    guard.known.resize(count, None);
    guard.open.resize(count, false);
    let (work, _) = guard.weigh(0, 0)?;
    if work > MAX_WORK.max(count.saturating_mul(4)) {
        return Err("The SVG is too complex: its elements refer to each other too often.".into());
    }
    Ok(())
}

impl<'a> Guard<'a> {
    /// Find the elements. What is not well-formed is left for the parser to
    /// refuse.
    fn read(&mut self, markup: &'a str) -> Result<()> {
        let mut path = vec![0];
        let mut rest = markup;
        let skip = |rest: &'a str, end: &str| rest.split_once(end).map_or("", |(_, rest)| rest);
        while let Some(at) = rest.find('<') {
            rest = &rest[at + 1..];
            if let Some(comment) = rest.strip_prefix("!--") {
                rest = skip(comment, "-->");
            } else if let Some(data) = rest.strip_prefix("![CDATA[") {
                rest = skip(data, "]]>");
            } else if rest.starts_with('?') {
                rest = skip(rest, "?>");
            } else if rest.starts_with('!') {
                // Entities could hide elements, but Skia refuses to read them.
                rest = &rest[1..];
            } else if rest.starts_with('/') {
                if path.len() > 1 {
                    path.pop();
                }
            } else {
                let end = tag_end(rest);
                let tag = &rest[..end];
                rest = &rest[end..];
                let index = self.elements.len();
                let element = self.element(tag, index);
                self.elements.push(element);
                self.elements[path[path.len() - 1]].children.push(index);
                if !tag.ends_with('/') {
                    path.push(index);
                    if path.len() > MAX_DEPTH {
                        return Err(too_deep());
                    }
                }
            }
        }
        Ok(())
    }

    fn element(&mut self, tag: &'a str, index: usize) -> Element<'a> {
        let mut element = Element::default();
        let mut rest = tag;
        while let Some((name, after)) = rest.split_once('=') {
            let after = after.trim_start();
            let Some(quote) = after.chars().next().filter(|c| matches!(c, '"' | '\'')) else {
                break;
            };
            let after = &after[1..];
            let (value, next) = after.split_once(quote).unwrap_or((after, ""));
            rest = next;
            let name = name.trim().rsplit(char::is_whitespace).next().unwrap_or("");
            if name == "id" {
                self.ids.entry(value).or_insert(index);
            } else if name.rsplit(':').next() == Some("href") {
                element.refers.extend(value.trim().strip_prefix('#'));
            }
            for part in value.split("url(").skip(1) {
                let target = part.split(')').next().unwrap_or("");
                let target = target.trim_matches(|c: char| c.is_whitespace() || "'\"".contains(c));
                element.refers.extend(target.strip_prefix('#'));
            }
        }
        element
    }

    /// How many elements drawing one takes, and how many levels.
    fn weigh(&mut self, index: usize, depth: usize) -> Result<(usize, usize)> {
        if self.open[index] {
            return Ok((0, 0));
        }
        if let Some((work, levels)) = self.known[index] {
            return match depth + levels > MAX_DEPTH {
                true => Err(too_deep()),
                false => Ok((work, levels)),
            };
        }
        if depth > MAX_DEPTH {
            return Err(too_deep());
        }
        self.open[index] = true;
        let element = std::mem::take(&mut self.elements[index]);
        let targets = element.refers.iter().filter_map(|id| self.ids.get(id));
        let below: Vec<usize> = element.children.iter().chain(targets).copied().collect();
        let (mut work, mut levels) = (1usize, 0);
        for next in below {
            let (more, deeper) = self.weigh(next, depth + 1)?;
            work = work.saturating_add(more);
            levels = levels.max(deeper + 1);
        }
        self.open[index] = false;
        self.known[index] = Some((work, levels));
        Ok((work, levels))
    }
}

/// Where a tag ends. A `>` in quotes does not count.
fn tag_end(text: &str) -> usize {
    let mut quote = None;
    for (at, byte) in text.bytes().enumerate() {
        match (quote, byte) {
            (None, b'>') => return at,
            (None, b'"' | b'\'') => quote = Some(byte),
            (Some(open), _) if open == byte => quote = None,
            _ => {}
        }
    }
    text.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn svg(content: &str) -> String {
        format!("<?xml version=\"1.0\"?><!-- <g> --><svg width=\"9\">{content}</svg>")
    }

    /// Groups that each use the one before `fan` times.
    fn uses(levels: usize, fan: usize) -> String {
        let mut out = "<g id=\"g0\"><rect/></g>".to_string();
        for i in 1..=levels {
            let link = format!("<use xlink:href='#g{}'/>", i - 1);
            out += &format!("<g id=\"g{i}\">{}</g>", link.repeat(fan));
        }
        svg(&format!("<defs>{out}</defs><use href=\"#g{levels}\"/>"))
    }

    #[test]
    fn allows_what_people_draw() {
        let path = "<path d=\"M0 0\" fill=\"url(#a)\" title='a > b'/>";
        let gradient = "<linearGradient id=\"a\"><stop/><stop/></linearGradient>";
        assert_eq!(
            check(&svg(&format!("{gradient}{}", path.repeat(50_000)))),
            Ok(())
        );
        assert_eq!(check(&uses(3, 10)), Ok(()));
        assert_eq!(check(&svg(&"<g>".repeat(100))), Ok(()));
        assert_eq!(check(&svg(&"<g></g>".repeat(1000))), Ok(()));
        assert_eq!(
            check(&svg(&format!("<!-- {} -->", "<g>".repeat(1000)))),
            Ok(())
        );
        assert_eq!(
            check(&svg(&format!("<![CDATA[{}]]>", "<g>".repeat(1000)))),
            Ok(())
        );
        assert_eq!(check(""), Ok(()));
        assert_eq!(check("<"), Ok(()));
        assert_eq!(check("<svg a=\"é"), Ok(()));
    }

    #[test]
    fn allows_circles_as_skia_leaves_them_out() {
        assert_eq!(check(&svg("<g id=\"a\"><use href=\"#a\"/></g>")), Ok(()));
        let two = "<mask id=\"a\" mask=\"url(#b)\"/><mask id=\"b\" mask=\"url( '#a' )\"/>";
        assert_eq!(check(&svg(two)), Ok(()));
    }

    #[test]
    fn refuses_what_would_never_end() {
        assert!(check(&svg(&"<g>".repeat(100_000))).is_err());
        assert!(check(&uses(9, 10)).is_err());
        assert!(check(&uses(60, 2)).is_err());
        assert!(check(&uses(100_000, 1)).is_err());
        let patterns: String = (1..12)
            .map(|i| {
                let fill = format!("<rect style=\"fill:url(#p{})\"/>", i - 1);
                format!("<pattern id='p{i}'>{}</pattern>", fill.repeat(9))
            })
            .collect();
        assert!(check(&svg(&patterns)).is_err());
    }
}
