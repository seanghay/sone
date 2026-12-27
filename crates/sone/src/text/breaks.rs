//! Where a line may break: at the places that Unicode's rules and dictionaries
//! give, from the ICU inside Skia, with the changes that Chrome makes to them.
//! The rules on top know more about Khmer, and keep URLs and phone numbers whole.
use std::{
    cell::Cell,
    ffi::{c_char, c_void, CStr},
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
    #[cfg_attr(windows, link_name = "u_getIntPropertyValue_78")]
    fn u_getIntPropertyValue(char: i32, property: i32) -> i32;
}

/// Where words can be divided, as with CSS `word-break`.
#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub enum Words {
    #[default]
    Normal,
    BreakAll,
    /// Only at spaces and punctuation. Unlike in CSS, that goes for Khmer too.
    KeepAll,
}

/// How strict to be about punctuation and small kana, as with CSS `line-break`.
#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub enum Strictness {
    #[default]
    Auto,
    Loose,
    Normal,
    Strict,
    /// Between any two letters, and at spaces too.
    Anywhere,
}

#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub struct Rules {
    pub words: Words,
    pub strictness: Strictness,
    /// Whether lines never end at a soft hyphen.
    pub unhyphenated: bool,
    /// Whether spaces are like letters, which lines can end after each of.
    pub every_space: bool,
}

impl Rules {
    /// Tells them apart, in front of a text.
    pub fn key(self) -> [char; 2] {
        let flags = self.unhyphenated as u8 * 2 + self.every_space as u8;
        [
            char::from(self.words as u8 * 8 + self.strictness as u8 + 1),
            char::from(flags + 1),
        ]
    }
}

/// Byte offsets in a text, without its start and end.
#[derive(Default)]
pub struct Breaks {
    pub at: Vec<usize>,
    /// Also those to use in a part that is too long for a line, if there are any
    /// more.
    pub finer: Vec<usize>,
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

/// Iterators of ICU by their index: what they look for, and the locale.
/// With any others, the data in WebAssembly has no rules to open.
const KINDS: [(i32, &CStr); 3] = [(0, c"en"), (1, c"en"), (2, c"en")];
const CHARACTER: usize = 0;
const WORD: usize = 1;
const LINE: usize = 2;

/// What to look at instead of a character. ICU has rules for these too, but
/// not in WebAssembly, and all they do is to count a few characters as others.
fn stand_in(c: char, strictness: Strictness) -> char {
    match strictness {
        // Small kana and the mark for long vowels.
        Strictness::Strict if class_of(c) == class::SMALL_KANA => '\u{309d}',
        // Marks that repeat what is before them.
        Strictness::Loose
            if matches!(
                c,
                '\u{3005}' | '\u{303b}' | '\u{309d}' | '\u{309e}' | '\u{30fd}' | '\u{30fe}'
            ) =>
        {
            '\u{3042}'
        }
        _ => c,
    }
}

/// Letters of languages in South East Asia that are written without spaces.
fn is_unspaced(c: char) -> bool {
    matches!(c,
        '\u{e00}'..='\u{eff}' | '\u{1000}'..='\u{109f}' | '\u{1780}'..='\u{17ff}'
        | '\u{1950}'..='\u{19ff}' | '\u{1a20}'..='\u{1aad}' | '\u{a9e0}'..='\u{a9ff}'
        | '\u{aa60}'..='\u{aadf}')
}

/// What must not begin a line or end one next to these. Unicode's rules expect a
/// space outside of quotes, which such text lacks.
fn is_never_first(c: char) -> bool {
    matches!(
        c,
        '។' | '៕'
            | '៖'
            | 'ៗ'
            | '៛'
            | ')'
            | ']'
            | '}'
            | '»'
            | '›'
            | '”'
            | '’'
            | '?'
            | '!'
            | '%'
            | ','
            | ';'
            | ':'
            | '.'
            | '…'
    )
}
fn is_never_last(c: char) -> bool {
    matches!(c, '(' | '[' | '{' | '«' | '‹' | '“' | '‘' | '$' | '#' | '@')
}
/// Joins the consonant after it to the one before.
const SUBSCRIPT: char = '\u{17d2}';

/// What separates words without being a letter: also the wide space of Chinese
/// and Japanese.
pub fn is_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\u{3000}')
}

/// The classes of [Unicode's rules](https://www.unicode.org/reports/tr14/) that
/// `break-all` is about, as numbered by ICU.
mod class {
    pub const AMBIGUOUS: i32 = 1;
    pub const LETTER: i32 = 2;
    pub const BREAK_AFTER: i32 = 4;
    pub const CLOSE: i32 = 8;
    pub const MARK: i32 = 9;
    pub const EXCLAMATION: i32 = 11;
    pub const HYPHEN: i32 = 13;
    pub const IDEOGRAPH: i32 = 14;
    pub const ELLIPSIS: i32 = 15;
    pub const INFIX: i32 = 16;
    pub const NUMBER: i32 = 19;
    pub const OPEN: i32 = 20;
    pub const POSTFIX: i32 = 21;
    pub const PREFIX: i32 = 22;
    pub const UNSPACED: i32 = 24;
    pub const SLASH: i32 = 27;
    pub const CLOSE_ROUND: i32 = 36;
    pub const SMALL_KANA: i32 = 37;
    pub const HEBREW: i32 = 38;
}

fn class_of(c: char) -> i32 {
    const LINE_BREAK: i32 = 0x1008;
    if c == '+' {
        return class::LETTER;
    }
    // SAFETY: a plain lookup, for any number.
    unsafe { u_getIntPropertyValue(c as i32, LINE_BREAK) }
}

/// Where `break-all` divides what the usual rules keep together: words and
/// numbers, but not in front of the punctuation after them.
fn divides(before: i32, after: i32, c: char, loose: bool) -> bool {
    use class::*;
    let word = matches!(after, AMBIGUOUS | LETTER | HYPHEN | HEBREW)
        || (after == BREAK_AFTER && (c == '|' || loose));
    match before {
        AMBIGUOUS | LETTER | BREAK_AFTER | NUMBER | UNSPACED | SLASH | HEBREW => {
            word || matches!(after, NUMBER | OPEN | PREFIX | UNSPACED)
        }
        CLOSE => word || matches!(after, NUMBER | PREFIX),
        CLOSE_ROUND => word || matches!(after, NUMBER | PREFIX | UNSPACED),
        EXCLAMATION | POSTFIX => word || matches!(after, NUMBER | POSTFIX | PREFIX),
        INFIX => word || after == NUMBER,
        HYPHEN => after == NUMBER,
        PREFIX => after == POSTFIX,
        _ => false,
    }
}

/// Browsers have rules of their own for ASCII, where a slash, for example, is no
/// place to end a line.
fn ascii(earlier: char, before: char, after: char) -> bool {
    match before {
        '-' if after.is_ascii_digit() => earlier.is_ascii_alphanumeric(),
        '-' => !"!$),./:;?]}".contains(after),
        '?' => !"!\"'),./:;?]}".contains(after),
        _ => "(<[{".contains(after) && "!\"#%&)*+,.:;=>\\]|}~".contains(before),
    }
}

/// Where the lines of a text may end.
pub fn breaks(text: &str, rules: Rules) -> Breaks {
    if text.is_empty() {
        return Breaks::default();
    }
    let usual = find(
        text,
        Rules {
            words: Words::Normal,
            ..rules
        },
    );
    let mut at = match rules.words {
        Words::Normal => usual.clone(),
        _ if rules.strictness == Strictness::Anywhere => usual.clone(),
        _ => find(text, rules),
    };
    if rules.strictness != Strictness::Anywhere && rules.words != Words::BreakAll {
        let whole = protected(text);
        at.retain(|at| !whole[*at]);
    }
    let finer = match at == usual {
        true => Vec::new(),
        false => usual,
    };
    Breaks { at, finer }
}

fn find(text: &str, rules: Rules) -> Vec<usize> {
    if rules.strictness == Strictness::Anywhere {
        return graphemes(text);
    }
    let loose = rules.strictness == Strictness::Loose;
    // Most text is ASCII, which needs none of these.
    let (mut lines, mut words, mut letters) = (None, None, None);
    let (mut earlier, mut before) = ('\0', '\0');
    let mut class = 0;
    let mut out = Vec::new();
    for (at, c) in text.char_indices() {
        let mut ends = || -> bool {
            if is_space(before) {
                return rules.every_space || !is_space(c);
            }
            if is_space(c) {
                // The same as after it, as spaces at the end of a line are not
                // seen. That way they are apart from the words.
                return !rules.every_space;
            }
            if before < ' ' || c < ' ' {
                return false;
            }
            let plain = before.is_ascii() && c.is_ascii();
            if plain && ascii(earlier, before, c) {
                return true;
            }
            if rules.words == Words::BreakAll {
                let next = class_of(c);
                let hyphens = loose
                    && matches!(c, '\u{2010}' | '\u{2013}')
                    && matches!(
                        class,
                        class::NUMBER | class::LETTER | class::UNSPACED | class::IDEOGRAPH
                    );
                if hyphens || divides(class, next, c, loose) {
                    let letters: &Vec<usize> = letters.get_or_insert_with(|| graphemes(text));
                    return before != SUBSCRIPT && letters.binary_search(&at).is_ok();
                }
            }
            if plain || before == SUBSCRIPT || c == SUBSCRIPT {
                return false;
            }
            if rules.words == Words::KeepAll && is_letter(before) && is_letter(c) {
                return false;
            }
            if rules.unhyphenated && before == SOFT_HYPHEN {
                return false;
            }
            if loose && class == class::ELLIPSIS && class_of(c) == class::ELLIPSIS {
                return true;
            }
            let lines = lines
                .get_or_insert_with(|| icu(LINE, text, rules.strictness).into_iter().peekable());
            while lines.next_if(|line| *line < at).is_some() {}
            let found = lines.peek() == Some(&at);
            if !is_unspaced(before) && !is_unspaced(c) {
                return found;
            }
            let straight = |c: char| c == '"' || c == '\'';
            let glue = |c: char| matches!(c, '\u{a0}' | '\u{202f}' | '\u{2060}' | '\u{feff}');
            if is_never_first(c) || is_never_last(before) {
                return false;
            }
            if found || straight(before) || straight(c) || glue(before) || glue(c) {
                return found;
            }
            // Inside of the language, both have it from the same dictionary.
            if [before, c].map(class_of) == [class::UNSPACED; 2] {
                return false;
            }
            let words: &Vec<usize> = words.get_or_insert_with(|| icu(WORD, text, rules.strictness));
            words.binary_search(&at).is_ok()
        };
        if at > 0 && ends() {
            out.push(at);
        }
        if rules.words == Words::BreakAll || loose {
            let next = class_of(c);
            if next != class::MARK {
                class = next;
            }
        }
        (earlier, before) = (before, c);
    }
    out
}

/// Shows a hyphen if a line ends there, and nothing otherwise.
pub const SOFT_HYPHEN: char = '\u{ad}';

/// Whether a new word begins where one span ends in a language without spaces and
/// the next one does. Names are put into text that way, and no dictionary has them.
pub fn is_seam(before: char, after: char) -> bool {
    // Vowels of Thai and Lao that belong to the letter after them, or before.
    let leads = matches!(before, '\u{e40}'..='\u{e44}' | '\u{ec0}'..='\u{ec4}');
    let follows = matches!(after,
        '\u{e2f}'..='\u{e33}' | '\u{e45}' | '\u{e46}' | '\u{eb0}'..='\u{eb3}' | '\u{ebd}' | '\u{ec6}');
    [before, after].map(class_of) == [class::UNSPACED; 2]
        && !leads
        && !follows
        && !is_never_first(after)
        && !is_one_letter(before, after)
}

/// Whether two characters are parts of the same letter, such as a mark on it.
pub fn is_one_letter(before: char, after: char) -> bool {
    let joined = || graphemes(&String::from_iter([before, after])).is_empty();
    before == SUBSCRIPT || !after.is_ascii() && joined()
}

/// Letters, numbers and the marks on them.
fn is_letter(c: char) -> bool {
    c.is_alphanumeric() || matches!(class_of(c), class::MARK | class::UNSPACED)
}

/// Whether a line had better not end at each offset, while a part this long still
/// fits in one: inside of URLs and of numbers such as "012-345-678".
fn protected(text: &str) -> Vec<bool> {
    let mut out = vec![false; text.len() + 1];
    let mut from = 0;
    while let Some((start, end)) = url(text, from) {
        out[start + 1..end].fill(true);
        from = end;
    }
    let mut window = ['\0'; 2];
    for (at, char) in text.char_indices() {
        let [left, middle] = window;
        let dash = matches!(middle, '-' | '\u{2010}'..='\u{2013}');
        if dash && left.is_ascii_digit() && char.is_ascii_digit() {
            out[at] = true;
            out[at - middle.len_utf8()] = true;
        }
        window = [middle, char];
    }
    out
}

/// Byte offsets of each boundary after the start, ending with the length.
fn icu(kind: usize, text: &str, strictness: Strictness) -> Vec<usize> {
    if text.is_empty() {
        return Vec::new();
    }
    thread_local! {
        static ITERATORS: [Iterator; KINDS.len()] =
            const { [const { Iterator(Cell::new(ptr::null_mut())) }; KINDS.len()] };
    }
    let mut units = Vec::with_capacity(text.len());
    let mut offsets = Vec::with_capacity(text.len() + 1);
    for (at, char) in text.char_indices() {
        let char = stand_in(char, strictness);
        units.extend_from_slice(char.encode_utf16(&mut [0; 2]));
        offsets.resize(units.len(), at);
    }
    offsets.push(text.len());

    ITERATORS.with(|iterators| {
        let slot = &iterators[kind].0;
        let mut status = 0;
        if slot.get().is_null() {
            load();
            let (what, locale) = KINDS[kind];
            // SAFETY: plain ICU calls; the iterator lives as long as the thread.
            let opened = unsafe { ubrk_open(what, locale.as_ptr(), ptr::null(), 0, &mut status) };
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

/// Load ICU's data, which is a file of its own on Windows. Skia only does so when
/// it first needs it, and ICU remembers what it did not find before that.
fn load() {
    skia_safe::shaper::icu::init();
    if cfg!(windows) {
        drop(skia_safe::Shaper::new_icu_bidi_run_iterator("a", 0));
    }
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
        icu(CHARACTER, text, Strictness::Auto)
    };
    out.pop();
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

    fn divided(text: &str, rules: Rules) -> Vec<&str> {
        let mut from = 0;
        let ends = breaks(text, rules).at.into_iter().chain([text.len()]);
        ends.map(|at| &text[std::mem::replace(&mut from, at)..at])
            .collect()
    }

    fn pieces(text: &str) -> Vec<&str> {
        divided(text, Rules::default())
    }

    fn with_words(text: &str, words: Words) -> Vec<&str> {
        let rules = Rules {
            words,
            ..Rules::default()
        };
        divided(text, rules)
    }

    fn with_strictness(text: &str, strictness: Strictness) -> Vec<&str> {
        let rules = Rules {
            strictness,
            ..Rules::default()
        };
        divided(text, rules)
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
            "and/or",
            "-5",
            "{x}",
            "„Haus“",
            "Font.load",
            "don't",
        ] {
            assert_eq!(pieces(text), [text]);
        }
        assert_eq!(pieces("well-known"), ["well-", "known"]);
        assert_eq!(pieces("a (b)[c]"), ["a", " ", "(b)", "[c]"]);
        assert_eq!(pieces("他说“你好”吗"), ["他", "说", "“你", "好”", "吗"]);
        assert_eq!(pieces("ខ្មែរ“ខ្មែរ”ខ្មែរ."), ["ខ្មែរ", "“ខ្មែរ”", "ខ្មែរ."]);
    }

    #[test]
    fn japanese_breaks_between_letters_but_not_at_punctuation() {
        assert_eq!(
            pieces("「猫」である。（笑）"),
            ["「猫」", "で", "あ", "る。", "（笑）"]
        );
        assert_eq!(pieces("中――文……"), ["中", "――", "文……"]);
        assert_eq!(pieces("한국어 글"), ["한", "국", "어", " ", "글"]);
    }

    #[test]
    fn strict_lines_do_not_begin_with_small_kana() {
        let text = "きっとスーパー";
        let begins = |parts: Vec<&str>, c| parts.iter().any(|part| part.starts_with(c));
        assert!(!begins(with_strictness(text, Strictness::Strict), 'っ'));
        assert!(!begins(with_strictness(text, Strictness::Strict), 'ー'));
        assert!(begins(with_strictness(text, Strictness::Loose), 'っ'));
        assert_eq!(
            with_strictness("a, b", Strictness::Anywhere),
            ["a", ",", " ", "b"]
        );
    }

    #[test]
    fn words_can_be_divided_or_kept() {
        assert_eq!(with_words("ab1.", Words::BreakAll), ["a", "b", "1."]);
        assert_eq!(
            with_words("日本語。日本", Words::KeepAll),
            ["日本語。", "日本"]
        );
        let khmer = "ភ្នំពេញ";
        let clusters = with_words(khmer, Words::BreakAll);
        assert!(clusters.len() > 1);
        assert!(clusters.iter().all(|part| !part.ends_with(SUBSCRIPT)));
        let text = "ភាសាខ្មែរ ជាភាសាផ្លូវការ";
        let parts = with_words(text, Words::KeepAll);
        assert_eq!(parts, ["ភាសាខ្មែរ", " ", "ជាភាសាផ្លូវការ"]);
        let rules = Rules {
            words: Words::KeepAll,
            ..Rules::default()
        };
        assert!(breaks(text, rules).finer.len() > 2);
    }

    #[test]
    fn urls_and_phone_numbers_are_only_divided_if_too_long() {
        let text = "see https://a.io/x-y?q=1 or www.sone.dev/docs now";
        let parts = pieces(text);
        assert!(parts.contains(&"https://a.io/x-y?q=1"), "{parts:?}");
        assert!(parts.contains(&"www.sone.dev/docs"), "{parts:?}");
        let finer = breaks(text, Rules::default()).finer;
        assert!(finer.iter().any(|at| text[*at..].starts_with("y?q")));
        assert_eq!(pieces("012-345-678"), ["012-345-678"]);
        assert_eq!(pieces("ABC-123"), ["ABC-", "123"]);
    }

    #[test]
    fn characters_can_forbid_or_allow_a_break() {
        assert_eq!(pieces("10\u{a0}km"), ["10\u{a0}km"]);
        assert_eq!(pieces("10\u{202f}km"), ["10\u{202f}km"]);
        assert_eq!(pieces("a-\u{2060}b"), ["a-\u{2060}b"]);
        assert_eq!(pieces("a\u{2011}b"), ["a\u{2011}b"]);
        assert_eq!(pieces("a\u{200b}b"), ["a\u{200b}", "b"]);
        assert_eq!(pieces("a\u{ad}b"), ["a\u{ad}", "b"]);
        let rules = Rules {
            unhyphenated: true,
            ..Rules::default()
        };
        assert_eq!(divided("a\u{ad}b", rules), ["a\u{ad}b"]);
        let rules = Rules {
            every_space: true,
            ..Rules::default()
        };
        assert_eq!(divided("a  b", rules), ["a ", " ", "b"]);
    }

    #[test]
    fn segments_khmer_with_a_dictionary() {
        let text = "ភាសាខ្មែរជាភាសាផ្លូវការ";
        let parts = pieces(text);
        assert!(parts.len() > 2, "{parts:?}");
        assert!(parts.iter().all(|part| !part.ends_with(SUBSCRIPT)));
        assert!(pieces("សួស្តី។").last().unwrap().ends_with('។'));
        // រ is a letter like any other, and ៛ the sign of the riel.
        assert!(pieces("នៅរាជធានី").contains(&"រាជធានី"));
        assert_eq!(pieces("១០០៛"), ["១០០៛"]);
    }

    #[test]
    fn graphemes_keep_clusters_together() {
        assert_eq!(graphemes("abc"), [1, 2]);
        assert_eq!(graphemes("e\u{301}x"), [3]);
        assert!(graphemes("").is_empty());
    }

    #[test]
    fn strictness_is_that_of_icu() {
        // Which has these rules in the data for Node.js.
        let icu = |locale: &CStr, text: &str| -> Vec<usize> {
            let units: Vec<u16> = text.encode_utf16().collect();
            let (mut status, mut out) = (0, Vec::new());
            load();
            // SAFETY: `units` lives longer than the iterator.
            unsafe {
                let length = units.len() as i32;
                let found = ubrk_open(2, locale.as_ptr(), units.as_ptr(), length, &mut status);
                assert!(status <= 0 && !found.is_null());
                while let next @ 0.. = ubrk_next(found) {
                    out.push(String::from_utf16_lossy(&units[..next as usize]).len());
                }
                ubrk_close(found);
            }
            out.pop();
            out
        };
        let wide = (0x2010..0x2030).chain(0x3001..0x3400).chain(0xff01..0xffa0);
        for c in wide.filter_map(char::from_u32) {
            for (before, after) in [("あ", "あ"), ("a", "字"), ("々", "ー"), ("…", "…")] {
                let text = format!("{before}{c}{c}{after}");
                for (locale, strictness) in [
                    (c"en", Strictness::Auto),
                    (c"en@lb=normal", Strictness::Normal),
                    (c"en@lb=loose", Strictness::Loose),
                    (c"en@lb=strict", Strictness::Strict),
                ] {
                    let rules = Rules {
                        strictness,
                        ..Rules::default()
                    };
                    // Rules on top are about spaces, and those of ICU have "々" begin
                    // a line even after a sign that belongs to what is next.
                    let sign = matches!(class_of(c), class::PREFIX | class::POSTFIX);
                    if !is_space(c) && !sign {
                        assert_eq!(
                            find(&text, rules),
                            icu(locale, &text),
                            "{text:?} {locale:?}"
                        );
                    }
                }
            }
        }
    }
}
