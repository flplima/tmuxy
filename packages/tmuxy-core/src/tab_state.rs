//! What plugins keep on a tab: `@tmuxy-tab-state`, a window option holding
//! `<plugin>.<key>=<value>` words with a space between them, written by
//! `tmuxy tab state` one word at a time. One option for every plugin, so
//! tmux is asked for one more column whatever is installed.

use std::collections::BTreeMap;

/// A tab's words: the value by `<plugin>.<key>`.
pub type TabState = BTreeMap<String, String>;

/// The longest value kept.
pub const MAX_VALUE: usize = 64;
/// The most words read off one tab.
pub const MAX_WORDS: usize = 64;

/// A plugin, action or verb name: lowercase ASCII letters, digits and `-`,
/// starting with a letter or digit, at most 40 long. Names reach tmux and
/// shell command lines (`tmuxy plugin exec <name> <id> <token>`), where this
/// alphabet needs no quoting.
pub fn is_valid_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 40
        && bytes[0] != b'-'
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

/// A value that is one word in the option and in a tmux format: letters,
/// digits and `._:@%+-`.
pub fn is_value(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_VALUE
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:@%+-".contains(&b))
}

/// The option's words, by `<plugin>.<key>`. The option is anyone's to set:
/// a word that is not one is left out.
pub fn parse(option: &str) -> TabState {
    let word = |word: &str| {
        let (name, value) = word.split_once('=')?;
        let (plugin, key) = name.split_once('.')?;
        (is_valid_name(plugin) && is_valid_name(key) && is_value(value))
            .then(|| (name.to_string(), value.to_string()))
    };
    option
        .split_whitespace()
        .filter_map(word)
        .take(MAX_WORDS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_word_that_is_not_one_is_left_out_and_the_rest_are_read() {
        let long = format!("a.long={}", "x".repeat(MAX_VALUE + 1));
        let option =
            format!(" a.b=1  c.d=main:2 nodot=1 a.=1 .b=1 a.b.c=1 a.e= A.b=1 a.f=x;y {long}");
        let read = parse(&option);
        assert_eq!(
            read.into_iter().collect::<Vec<_>>(),
            [("a.b".into(), "1".into()), ("c.d".into(), "main:2".into())]
        );
        assert!(parse("").is_empty());
    }
}
