//! Where links may lead.
use std::fmt::Write;

use crate::error::Result;

/// Anything else could run code or open local files.
const SCHEMES: &[&str] = &["http://", "https://", "mailto:", "tel:"];

#[derive(Clone, PartialEq, Debug)]
pub enum Link {
    /// Only printable ASCII, as PDF requires.
    Url(String),
    /// The name of a place in the document.
    Anchor(String),
}

impl Link {
    pub fn parse(text: &str) -> Result<Self> {
        let text = text.trim();
        if let Some(name) = text.strip_prefix('#').filter(|name| !name.is_empty()) {
            return Ok(Self::Anchor(name.into()));
        }
        let allowed = |scheme: &&str| {
            let start = text.get(..scheme.len());
            text.len() > scheme.len() && start.is_some_and(|s| s.eq_ignore_ascii_case(scheme))
        };
        if !SCHEMES.iter().any(|scheme| allowed(&scheme)) {
            return Err(format!(
                "Invalid link {text:?}. Links start with http://, https://, mailto:, tel: or #."
            ));
        }
        let mut url = String::with_capacity(text.len());
        for byte in text.bytes() {
            match byte {
                b'"' | b'<' | b'>' | b'\\' | b'^' | b'`' | b'{' | b'|' | b'}' => {
                    write!(url, "%{byte:02X}").unwrap()
                }
                b'!'..=b'~' => url.push(byte as char),
                _ => write!(url, "%{byte:02X}").unwrap(),
            }
        }
        Ok(Self::Url(url))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links() {
        let url = |text: &str| Ok(Link::Url(text.into()));
        assert_eq!(
            Link::parse("https://a.com/?q=1#b"),
            url("https://a.com/?q=1#b")
        );
        assert_eq!(Link::parse(" MAILTO:me@a.com"), url("MAILTO:me@a.com"));
        assert_eq!(Link::parse("tel:+855 12"), url("tel:+855%2012"));
        assert_eq!(
            Link::parse("http://a.com/é\"<"),
            url("http://a.com/%C3%A9%22%3C")
        );
        assert_eq!(Link::parse("#one two"), Ok(Link::Anchor("one two".into())));
        for bad in [
            "",
            "#",
            "https://",
            "a.com",
            "/etc/passwd",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "java\nscript:alert(1)",
            "data:text/html,a",
            "sone:0001:00",
            "ftp://a.com",
        ] {
            assert!(Link::parse(bad).is_err(), "{bad}");
        }
    }
}
