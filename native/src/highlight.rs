//! Syntax highlighting with TextMate grammars and themes supplied by JS.
use serde_json::{json, Value};
use shiki::{Highlighter as Engine, LanguageInput, RawGrammar, RawTheme};

use crate::engine::Result;

pub struct Highlighter(Engine);

fn strings(value: &Value) -> impl Iterator<Item = &str> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
}

impl Highlighter {
    /// `source` is `{ languages, themes }`: grammars and themes in the format of
    /// the `shiki` npm package.
    pub fn new(source: &str) -> Result<Self> {
        let source: Value = serde_json::from_str(source).map_err(|e| e.to_string())?;
        let list = |key: &str| source[key].as_array().cloned().unwrap_or_default();
        let name = |value: &Value| value["name"].as_str().unwrap_or_default().to_owned();

        let mut builder = Engine::builder();
        for language in list("languages") {
            let name = name(&language);
            let grammar = RawGrammar::from_json(&name, &language.to_string());
            let mut input = LanguageInput::new(name, grammar.map_err(|e| e.to_string())?);
            input.aliases = strings(&language["aliases"]).map(Into::into).collect();
            input.inject_to = strings(&language["injectTo"]).map(Into::into).collect();
            builder = builder.language_definition(input);
        }
        let mut themes = Vec::new();
        for theme in list("themes") {
            let name = name(&theme);
            let raw = RawTheme::from_json(&name, &theme.to_string()).map_err(|e| e.to_string())?;
            themes.push((name, raw));
        }
        let engine = builder.themes(themes).build();
        engine.map(Self).map_err(|e| e.to_string())
    }

    /// Lines of `[text, color, font style bits]` as JSON, for the theme at index
    /// `theme`. Neighbours that look the same are one token.
    pub fn tokens(&mut self, code: &str, language: &str, theme: usize) -> Result<String> {
        let lines = self
            .0
            .code_to_tokens_with_themes(code, language)
            .map_err(|e| e.to_string())?;
        let mut output = Vec::with_capacity(lines.len());
        for line in lines {
            let mut tokens: Vec<(String, _, u8)> = Vec::with_capacity(line.len());
            for token in line {
                let style = token.styles.get(theme).ok_or("Unknown theme.")?;
                let bits = style.font_style.bits();
                match tokens.last_mut() {
                    Some((text, color, last)) if *color == style.color && *last == bits => {
                        text.push_str(&token.content);
                    }
                    _ => tokens.push((token.content, style.color.clone(), bits)),
                }
            }
            output.push(
                tokens
                    .iter()
                    .map(|(text, color, bits)| json!([text, &**color, bits]))
                    .collect::<Value>(),
            );
        }
        Ok(Value::Array(output).to_string())
    }
}
