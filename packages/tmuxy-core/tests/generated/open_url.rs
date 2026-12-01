//! What the `browser` script needs to hand a URL to the client: the marker it
//! writes, the longest URL, and the rule a link is checked by.

use std::fmt::Write as _;

use tmuxy_core::constants as k;

use super::quoted;

pub fn shell(out: &mut String) {
    // ANSI-C quoting: the set holds both a quote and a backslash.
    let forbidden: String = k::URL_FORBIDDEN_CHARS
        .iter()
        .map(|c| match c {
            '\\' | '\'' => format!("\\{c}"),
            c => c.to_string(),
        })
        .collect();
    let _ = writeln!(
        out,
        "\n# How the browser script hands a URL to the client (`OPEN_URL_MARKER`), and\n\
         # which URLs it hands over (`host::command::is_openable_url`).\n\
         OPEN_URL_MARKER={}\nMAX_OPEN_URL_BYTES={}\nOPENABLE_URL_SCHEMES={}\nURL_FORBIDDEN_CHARS=$'{forbidden}'",
        quoted(k::OPEN_URL_MARKER),
        k::MAX_OPEN_URL_BYTES,
        quoted(&k::OPENABLE_URL_SCHEMES.join(" ")),
    );
}

/// Links and whether core's `is_openable_url` opens them, for the client's
/// rule to be held to (`infra/__tests__/openUrl.test.ts`).
pub fn openable_url_cases() -> String {
    let cases = [
        "https://example.com/a?b=c",
        "HTTP://EXAMPLE.COM",
        "mailto:someone@example.com",
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://example.com/\u{1b}[31m",
        "https://example.com/\"&calc.exe",
        "https://example.com/'x",
        "https://example.com/a b",
        "https://example.com/a\u{a0}b",
        "https://example.com/a\u{85}b",
        "https://example.com/a\u{feff}b",
        "https://example.com/a\u{2028}b",
        "https://example.com/<x>",
        "https://example.com/{x}|^`\\",
        "https://example.com/caf\u{e9}",
        "",
    ];
    let rows: Vec<String> = cases
        .iter()
        .map(|url| {
            format!(
                "  [{}, {}]",
                json_ascii(url),
                tmuxy_core::host::command::is_openable_url(url)
            )
        })
        .collect();
    format!("[\n{}\n]\n", rows.join(",\n"))
}

/// A JSON string with everything outside printable ASCII escaped, so the
/// fixture shows each case's character by its code.
fn json_ascii(value: &str) -> String {
    let mut out = String::from('"');
    for c in value.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            ' '..='~' => out.push(c),
            c => {
                let _ = write!(out, "\\u{:04x}", u32::from(c));
            }
        }
    }
    out.push('"');
    out
}
