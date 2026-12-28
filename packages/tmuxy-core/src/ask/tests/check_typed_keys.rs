//! [`check_typed_keys`]: a control byte in typed text is refused, a named
//! control key is not.

use super::*;

fn k(words: &[&str]) -> Vec<String> {
    words.iter().map(|w| w.to_string()).collect()
}

#[test]
fn a_control_character_in_typed_text_is_refused_and_named() {
    for bad in [
        "echo \u{15}rm -rf ~/work",
        "\u{1b}[A",
        "ls\u{7f}\u{7f}",
        "a\u{9b}b",
        "\u{3}",
    ] {
        let why = check_typed_keys(&k(&["make", bad, "Enter"])).unwrap_err();
        assert!(
            why.starts_with("key 2 holds the control character U+"),
            "{why}"
        );
        assert!(why.contains("by its name"), "{why}");
    }
}

#[test]
fn tab_lf_cr_and_named_keys_are_typed() {
    let fine = k(&[
        "a\tb",
        "line\nnext\r",
        "C-c",
        "Escape",
        "Up",
        "^U",
        "0x15",
        "Enter",
    ]);
    assert_eq!(check_typed_keys(&fine), Ok(()));
    assert_eq!(check_typed_keys(&k(&["héllo \u{202e}x"])), Ok(()));
}
