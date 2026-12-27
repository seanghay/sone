//! Where a line may break. Word boundaries come from the ICU inside Skia, the
//! same one Chrome uses, and so do the rules for punctuation between them. The
//! rules on top keep Khmer, URLs and phone numbers together.
use std::{
    cell::Cell,
    ffi::{c_char, c_void},
    ptr,
};

// Part of the ICU that Skia is built with. On Windows, rust-skia keeps ICU's
// version in the names, so they cannot clash with the system's own ICU. The
// number changes with `U_ICU_VERSION_MAJOR_NUM` when Skia is updated.
extern "C" {
    #[cfg_attr(windows, link_name = "ubrk_open_78")]
    fn ubrk_open(
        kind: i32,
        locale: *const c_char,
        text: *const u16,
        length: i32,
        status: *mut i32,
    ) -> *mut c_void;
    #[cfg_attr(windows, link_name = "ubrk_setText_78")]
    fn ubrk_setText(iterator: *mut c_void, text: *const u16, length: i32, status: *mut i32);
    #[cfg_attr(windows, link_name = "ubrk_next_78")]
    fn ubrk_next(iterator: *mut c_void) -> i32;
    #[cfg_attr(windows, link_name = "ubrk_close_78")]
    fn ubrk_close(iterator: *mut c_void);
}

/// An open iterator, or null before its first use.
struct Iterator(Cell<*mut c_void>);

impl Drop for Iterator {
    fn drop(&mut self) {
        if !self.0.get().is_null() {
            // SAFETY: opened by `ubrk_open`, and nothing else refers to it.
            unsafe { ubrk_close(self.0.get()) }
        }
    }
}

const CHARACTER: usize = 0;
const WORD: usize = 1;
const LINE: usize = 2;

/// Punctuation and small kana that must not start a line, and what must not end
/// one.
const NOT_FIRST: &str = "\
    ។៕)]?!»៖$រៗ%,;:、。，．・：；？！゛゜ヽヾゝゞ々〻ー）］｝｠〕〉》」』】〙〗〟〜～゠‼⁇⁈⁉％‰℃\
    ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ";
const NOT_LAST: &str = "([«$#@（［｛｟〔〈《「『【〘〖〝￥＄￡＃";

/// More of these for lines from top to bottom, where a line can end after nearly
/// every letter, and next to letters of [`is_unspaced`].
const NOT_FIRST_UPRIGHT: &str = "–…‥.'’”}›";
const NOT_LAST_UPRIGHT: &str = "‘“{‹";
/// Dashes are not split either.
const DASHES: &str = "—―─";

/// Letters that are not written in words with spaces between them, but Korean is.
pub fn is_upright(c: char) -> bool {
    matches!(c,
        '\u{2e80}'..='\u{312f}' | '\u{3190}'..='\u{a4cf}' | '\u{f900}'..='\u{faff}'
        | '\u{fe30}'..='\u{fe4f}' | '\u{ff01}'..='\u{ff9f}' | '\u{1b000}'..='\u{1b16f}'
        | '\u{20000}'..='\u{3ffff}')
}

/// Letters of languages in South East Asia that are written without spaces.
pub fn is_unspaced(c: char) -> bool {
    matches!(c,
        '\u{e00}'..='\u{eff}' | '\u{1000}'..='\u{109f}' | '\u{1780}'..='\u{17ff}'
        | '\u{1950}'..='\u{19ff}' | '\u{1a20}'..='\u{1aad}' | '\u{a9e0}'..='\u{a9ff}'
        | '\u{aa60}'..='\u{aadf}')
}

/// Byte offsets of each boundary after the start, ending with the length.
fn icu(kind: usize, text: &str) -> Vec<usize> {
    // Shaping loads ICU's data on Windows, and empty text is never shaped.
    if text.is_empty() {
        return Vec::new();
    }
    thread_local! {
        static ITERATORS: [Iterator; 3] =
            const { [const { Iterator(Cell::new(ptr::null_mut())) }; 3] };
    }
    let units: Vec<u16> = text.encode_utf16().collect();
    let mut offsets = Vec::with_capacity(units.len() + 1);
    for (at, char) in text.char_indices() {
        offsets.extend(std::iter::repeat_n(at, char.len_utf16()));
    }
    offsets.push(text.len());

    ITERATORS.with(|iterators| {
        let slot = &iterators[kind].0;
        let mut status = 0;
        if slot.get().is_null() {
            skia_safe::shaper::icu::init();
            // SAFETY: plain ICU calls; the iterator lives as long as the thread.
            let opened =
                unsafe { ubrk_open(kind as i32, c"en".as_ptr(), ptr::null(), 0, &mut status) };
            if status > 0 || opened.is_null() {
                return fallback(kind, text);
            }
            slot.set(opened);
        }
        let mut out = Vec::new();
        // SAFETY: `units` outlives the iteration, and the text is always set
        // again before the iterator is next used.
        unsafe {
            ubrk_setText(slot.get(), units.as_ptr(), units.len() as i32, &mut status);
            if status > 0 {
                return fallback(kind, text);
            }
            loop {
                let next = ubrk_next(slot.get());
                if next < 0 {
                    break;
                }
                out.push(offsets[next as usize]);
            }
        }
        out
    })
}

/// Without ICU data: break around whitespace, or between any two characters.
fn fallback(kind: usize, text: &str) -> Vec<usize> {
    let mut out = Vec::new();
    let mut previous = None;
    for (at, char) in text.char_indices() {
        let space = char.is_whitespace();
        if at > 0 && (kind == CHARACTER || previous != Some(space)) {
            out.push(at);
        }
        previous = Some(space);
    }
    if !text.is_empty() {
        out.push(text.len());
    }
    out
}

/// Boundaries between user-perceived characters, excluding both ends.
pub fn graphemes(text: &str) -> Vec<usize> {
    let mut out = if text.is_ascii() && !text.contains('\r') {
        (1..=text.len()).collect()
    } else {
        icu(CHARACTER, text)
    };
    out.pop();
    out
}

/// Places a line from top to bottom may break, excluding both ends.
pub fn upright(text: &str) -> Vec<usize> {
    let around = |at: usize| {
        let previous = text[..at].chars().next_back().unwrap_or(' ');
        (previous, text[at..].chars().next().unwrap_or(' '))
    };
    let mut boundaries = icu(WORD, text);
    boundaries.pop();
    boundaries.extend(graphemes(text).into_iter().filter(|&at| {
        let (previous, next) = around(at);
        is_upright(previous) || is_upright(next)
    }));
    boundaries.sort_unstable();
    boundaries.dedup();
    boundaries = allowed(text, boundaries);
    boundaries.retain(|&at| {
        let (previous, next) = around(at);
        let first = NOT_FIRST_UPRIGHT.contains(next) && !previous.is_whitespace();
        let dash = DASHES.contains(previous) && previous == next;
        !first && !dash && !NOT_LAST_UPRIGHT.contains(previous)
    });
    boundaries
}

/// Places a line may break, excluding both ends.
pub fn words(text: &str) -> Vec<usize> {
    let mut boundaries = icu(WORD, text);
    boundaries.pop();
    boundaries = allowed(text, boundaries);

    // Words end before a full stop, a hyphen or a quote too, but lines do not.
    let mut lines = None;
    boundaries.retain(|&at| {
        let previous = text[..at].chars().next_back().unwrap_or(' ');
        let next = text[at..].chars().next().unwrap_or(' ');
        if previous.is_whitespace() || next.is_whitespace() {
            return true;
        }
        let straight = |c: char| c == '"' || c == '\'';
        // Unicode's rules expect a space outside of quotes, which these lack.
        if (is_unspaced(previous) || is_unspaced(next)) && !straight(previous) && !straight(next) {
            return !NOT_FIRST_UPRIGHT.contains(next) && !NOT_LAST_UPRIGHT.contains(previous);
        }
        let lines: &Vec<usize> = lines.get_or_insert_with(|| icu(LINE, text));
        lines.binary_search(&at).is_ok()
    });
    boundaries
}

/// The places among those where words end that have a space, for scripts that
/// have none between their words. Others break as usual.
pub fn spaces(text: &str) -> Vec<usize> {
    let gap = |c: char| c.is_whitespace() || c == ZERO_WIDTH_SPACE;
    let letter = |c: char| is_unspaced(c) || is_upright(c);
    let mut boundaries = words(text);
    boundaries.retain(|&at| {
        let previous = text[..at].chars().next_back().unwrap_or(' ');
        let next = text[at..].chars().next().unwrap_or(' ');
        gap(previous) || gap(next) || !(letter(previous) || letter(next))
    });
    boundaries
}

/// Shows nothing, but says that a line may break.
const ZERO_WIDTH_SPACE: char = '\u{200b}';

fn allowed(text: &str, mut boundaries: Vec<usize>) -> Vec<usize> {
    if boundaries.is_empty() {
        return boundaries;
    }
    let protected = protected(text);
    boundaries.retain(|&at| {
        let next = text[at..].chars().next();
        let previous = text[..at].chars().next_back();
        !protected[at]
            // A Khmer subscript sign joins the consonant after it.
            && previous != Some('\u{17d2}')
            && !next.is_some_and(|c| c == '\u{17d2}' || NOT_FIRST.contains(c))
            && !previous.is_some_and(|c| NOT_LAST.contains(c))
    });
    boundaries
}

fn protected(text: &str) -> Vec<bool> {
    let mut out = vec![false; text.len() + 1];
    let inline_space = |c: char| c.is_whitespace() && c != '\n' && c != '\r';

    // Non-breaking space and word joiner glue their surroundings together.
    for (at, char) in text.char_indices() {
        if char != '\u{a0}' && char != '\u{2060}' {
            continue;
        }
        let after = &text[at + char.len_utf8()..];
        let start = text[..at].trim_end_matches(inline_space).len();
        let end = text.len() - after.trim_start_matches(inline_space).len();
        out[start..=end].fill(true);
    }

    // The inside of a URL; wrapping before or after it is fine.
    let mut from = 0;
    while let Some((start, end)) = url(text, from) {
        out[start + 1..end].fill(true);
        from = end;
    }

    // Digit groups ("012-345") and dotted or apostrophised words ("Font.load").
    let mut window = ['\0'; 2];
    for (at, char) in text.char_indices() {
        let [left, middle] = window;
        let digits = left.is_ascii_digit()
            && char.is_ascii_digit()
            && matches!(middle, '-' | '.' | '\u{2010}'..='\u{2013}');
        let word = left.is_alphanumeric()
            && char.is_alphanumeric()
            && matches!(middle, '.' | '\'' | '\u{2019}');
        if digits || word {
            out[at] = true;
            out[at - middle.len_utf8()] = true;
        }
        window = [middle, char];
    }
    out
}

/// The next URL at or after `from`, as a byte range.
fn url(text: &str, from: usize) -> Option<(usize, usize)> {
    let allowed = |c: char| !c.is_whitespace() && !"<>\"{}|\\^`[]".contains(c);
    let mut at = from;
    loop {
        let rest = &text[at..];
        let start = at
            + ["http://", "https://", "ftp://", "www."]
                .iter()
                .filter_map(|scheme| rest.find(scheme))
                .min()?;
        let rest = &text[start..];
        let end = start + rest.find(|c| !allowed(c)).unwrap_or(rest.len());
        let valid = match rest.strip_prefix("www.") {
            Some(host) => {
                let host = host.split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '.');
                let mut labels = host.into_iter().next().unwrap_or("").split('.');
                labels
                    .next()
                    .is_some_and(|l| !l.is_empty() && !l.starts_with('-'))
                    && labels.next().is_some_and(|l| {
                        l.len() >= 2 && l.bytes().take(2).all(|b| b.is_ascii_alphabetic())
                    })
            }
            None => !rest[..end - start].ends_with("://"),
        };
        if valid {
            return Some((start, end));
        }
        at = start + 4;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pieces(text: &str) -> Vec<&str> {
        let mut from = 0;
        let mut out = Vec::new();
        for at in words(text).into_iter().chain([text.len()]) {
            out.push(&text[from..at]);
            from = at;
        }
        out
    }

    #[test]
    fn breaks_between_words() {
        assert_eq!(
            pieces("Hello big world"),
            ["Hello", " ", "big", " ", "world"]
        );
        assert_eq!(pieces(""), [""]);
    }

    #[test]
    fn upright_lines_break_between_letters_but_not_at_punctuation() {
        let pieces = |text: &'static str| {
            let ends = upright(text).into_iter().chain([text.len()]);
            let mut from = 0;
            ends.map(|at| &text[std::mem::replace(&mut from, at)..at])
                .collect::<Vec<_>>()
        };
        assert_eq!(
            pieces("「猫」である。（笑）"),
            ["「猫」", "で", "あ", "る。", "（笑）"]
        );
        assert_eq!(
            pieces("きっとABC defを"),
            ["きっ", "と", "ABC", " ", "def", "を"]
        );
        assert_eq!(pieces("中――文……"), ["中", "――", "文……"]);
        assert_eq!(pieces("한국어 글"), ["한국어", " ", "글"]);
        assert_eq!(pieces("end. “a”"), ["end.", " ", "“a”"]);
    }

    #[test]
    fn lines_do_not_begin_or_end_with_the_wrong_punctuation() {
        let text = "「猫」です。（笑）とスーパーへ、￥100";
        for at in words(text) {
            let previous = text[..at].chars().next_back().unwrap();
            let next = text[at..].chars().next().unwrap();
            assert!(!"。、」）ー".contains(next), "{next} at {at}");
            assert!(!"「（￥".contains(previous), "{previous} at {at}");
        }
    }

    #[test]
    fn punctuation_stays_with_its_word() {
        for text in [
            "apart.",
            "wait...",
            "what…",
            "“all”",
            "\"all\"",
            "‘none’",
            "'single'",
            "users’",
            "name@site.com",
            "(perhaps),",
            "50%",
            "$100",
            "v2.0,",
            "i.e.",
            "1/2",
            "-5",
            "{x}",
            "„Haus“",
        ] {
            assert_eq!(pieces(text), [text]);
        }
        assert_eq!(pieces("well-known"), ["well-", "known"]);
        assert_eq!(pieces("and/or"), ["and/", "or"]);
        assert_eq!(pieces("他说“你好”吗"), ["他", "说", "“你好”", "吗"]);
        assert_eq!(pieces("ខ្មែរ“ខ្មែរ”ខ្មែរ."), ["ខ្មែរ", "“ខ្មែរ”", "ខ្មែរ."]);
    }

    #[test]
    fn keeps_urls_whole() {
        let parts = pieces("see https://a.io/x-y?q=1 or www.sone.dev/docs now");
        assert!(parts.contains(&"https://a.io/x-y?q=1"), "{parts:?}");
        assert!(parts.contains(&"www.sone.dev/docs"), "{parts:?}");
    }

    #[test]
    fn keeps_numbers_dotted_words_and_glue_whole() {
        assert_eq!(pieces("012-345-678"), ["012-345-678"]);
        assert_eq!(pieces("Font.load"), ["Font.load"]);
        assert_eq!(pieces("don't"), ["don't"]);
        assert_eq!(pieces("10\u{a0}km"), ["10\u{a0}km"]);
        assert_eq!(pieces("a \u{2060} b"), ["a \u{2060} b"]);
    }

    #[test]
    fn segments_khmer_with_a_dictionary() {
        let text = "ភាសាខ្មែរជាភាសាផ្លូវការ";
        let parts = pieces(text);
        assert!(parts.len() > 2, "{parts:?}");
        assert!(parts.iter().all(|p| !p.ends_with('\u{17d2}')));
        assert!(pieces("សួស្តី។").last().unwrap().ends_with('។'));
    }

    #[test]
    fn graphemes_keep_clusters_together() {
        assert_eq!(graphemes("abc"), [1, 2]);
        assert_eq!(graphemes("e\u{301}x"), [3]);
        assert!(graphemes("").is_empty());
    }
}
