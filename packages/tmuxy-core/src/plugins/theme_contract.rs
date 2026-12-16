//! The styling surface a theme may rely on (docs/PLUGIN-API.md § "Themes"):
//! the custom properties it sets and the selectors it may use. Class names
//! and the DOM are not API; `tmuxy plugin check` warns on a theme that
//! reaches past this, and fails on nothing.

use crate::session::{without_comments, DEFAULT_MODE_TOKEN};

/// The custom properties a theme sets: [`DEFAULT_MODE_TOKEN`], and in
/// `:root.theme-dark` and `:root.theme-light` every one `themes/default.css`
/// sets (a test holds the two equal; the active outline among them, which the
/// app's stylesheet also declares, so a theme may leave it out), then the
/// fonts, the chrome's shapes and the pane headers the app's own stylesheet
/// sets, each defaulting to the look without them (the headers derived from
/// the palette and the accent).
pub const TOKENS: &[&str] = &[
    "--accent-blue-bg",
    "--accent-blue-bg-active",
    "--accent-blue-bg-hover",
    "--accent-blue-light",
    "--accent-green",
    "--accent-green-bg",
    "--accent-orange",
    "--bg-black",
    "--bg-dark",
    "--bg-dark-alt",
    "--bg-elevated-alt",
    "--bg-highlight",
    "--bg-highlight-alt",
    "--bg-medium",
    "--border-light",
    "--border-medium",
    "--cursor-bg",
    "--cursor-inactive",
    "--cursor-text",
    "--error-color",
    "--error-light",
    "--link-active",
    "--link-color",
    "--link-hover",
    "--pane-focus-border",
    "--shadow-lg",
    "--shadow-md",
    "--shadow-sm",
    "--term-background",
    "--term-black",
    "--term-blue",
    "--term-bright-black",
    "--term-bright-blue",
    "--term-bright-cyan",
    "--term-bright-green",
    "--term-bright-magenta",
    "--term-bright-red",
    "--term-bright-white",
    "--term-bright-yellow",
    "--term-cyan",
    "--term-foreground",
    "--term-green",
    "--term-magenta",
    "--term-red",
    "--term-white",
    "--term-yellow",
    "--text-dark",
    "--text-dimmed",
    "--text-muted",
    "--text-primary",
    "--text-quiet",
    "--text-secondary",
    "--text-subtle",
    "--theme-accent",
    DEFAULT_MODE_TOKEN,
    "--tmux-status-bg",
    "--window-bg-rgb",
    "--font-mono",
    "--font-size-base",
    "--font-size-md",
    "--font-size-lg",
    "--window-bg-image",
    "--topbar-bg",
    "--sidebar-bg",
    "--sidebar-bold-synthesis",
    "--pane-inset",
    "--pane-padding",
    "--pane-radius",
    "--pane-outline-width",
    "--pane-bg-image",
    "--pane-shadow",
    "--pane-shadow-active",
    "--pane-inactive-filter",
    "--pane-title-bg",
    "--pane-title-align",
    "--pane-header-bg",
    "--pane-header-bg-active",
    "--pane-header-accent",
    "--pane-header-text-active",
    "--pane-header-text-inactive",
    "--pane-header-text-shown",
    "--pane-header-pattern",
    "--pane-header-pattern-active",
    "--pane-group-pattern-active",
    "--pane-group-shown-pattern-active",
    "--pane-header-border",
    "--pane-header-border-active",
    "--pane-line",
    "--tab-radius",
    "--tab-bg",
    "--tab-bg-hover",
    "--tab-bg-active",
    "--tab-bg-active-hover",
    "--tab-text-active",
    "--tab-outline-active",
    "--tab-shadow-active",
    "--tab-add-bg",
    "--tab-add-border",
    "--tab-add-radius",
    "--status-bg-image",
    "--status-radius",
    "--status-inset",
    "--radius-sm",
    "--radius-md",
    "--radius-lg",
    "--mark-input-active",
    "--mark-error-active",
    "--mark-input-header",
    "--mark-error-header",
    "--pane-header-icon-opacity-active",
    "--pane-header-close-opacity-active",
    "--backdrop-bg",
];

/// The attributes tmuxy sets on every item it draws in a bar.
pub const ATTRIBUTES: &[&str] = &["data-item", "data-area", "data-class"];

/// The classes of the root element: the mode a theme styles.
const ROOT_CLASSES: &[&str] = &["theme-dark", "theme-light"];

const PSEUDO: &[&str] = &[
    "root",
    "hover",
    "focus",
    "focus-visible",
    "focus-within",
    "active",
    "first-child",
    "last-child",
];
const PSEUDO_ELEMENTS: &[&str] = &["before", "after"];
/// Pseudo-classes whose argument is a selector list, checked the same way.
const NESTING: &[&str] = &["not", "is", "where", "has"];

/// Each selector of `css` that reaches past the contract: its line and
/// what it names.
pub fn selector_warnings(css: &str) -> Vec<(usize, String)> {
    let text = without_comments(css);
    let mut warnings = Vec::new();
    let mut prelude = String::new();
    let mut prelude_at = 0;
    let mut depth = 0usize;
    // The depth of a block of declarations (or of an at-rule skipped
    // whole), whose text is not a selector.
    let mut skipping: Option<usize> = None;
    for (at, ch) in text.char_indices() {
        match ch {
            '{' => {
                depth += 1;
                let head = prelude.trim();
                if skipping.is_none() {
                    let container = ["@media", "@supports", "@layer", "@container"]
                        .iter()
                        .any(|rule| head.starts_with(rule));
                    if head.starts_with('@') && !container {
                        skipping = Some(depth);
                    } else if !head.starts_with('@') {
                        let line = text[..prelude_at].matches('\n').count() + 1;
                        warnings.extend(outside(head).into_iter().map(|what| (line, what)));
                        skipping = Some(depth);
                    }
                }
                prelude.clear();
            }
            '}' => {
                if skipping == Some(depth) {
                    skipping = None;
                }
                depth = depth.saturating_sub(1);
                prelude.clear();
            }
            ';' if skipping.is_none() => prelude.clear(),
            _ => {
                if prelude.trim().is_empty() && !ch.is_whitespace() {
                    prelude_at = at;
                }
                prelude.push(ch);
            }
        }
    }
    warnings
}

/// What a selector list names outside the contract, each once.
fn outside(selectors: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = selectors;
    while let Some(ch) = rest.chars().next() {
        let (taken, problem) = token(rest, ch);
        if let Some(problem) = problem.filter(|p| !found.contains(p)) {
            found.push(problem);
        }
        rest = &rest[taken.max(ch.len_utf8())..];
    }
    found
}

fn ident_len(text: &str) -> usize {
    text.find(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .unwrap_or(text.len())
}

/// The length of the token at the start of `text`, and what it names that
/// the contract does not hold.
fn token(text: &str, ch: char) -> (usize, Option<String>) {
    match ch {
        '[' => {
            let end = text.find(']').map_or(text.len(), |e| e + 1);
            let name_len = ident_len(&text[1..]);
            let name = &text[1..1 + name_len];
            let ok = ATTRIBUTES.contains(&name);
            (end, (!ok).then(|| format!("[{name}]")))
        }
        ':' => {
            let element = text.starts_with("::");
            let start = if element { 2 } else { 1 };
            let len = ident_len(&text[start..]);
            let name = &text[start..start + len];
            let after = &text[start + len..];
            if !element && NESTING.contains(&name) && after.starts_with('(') {
                let close = matching_paren(after);
                let inner = outside(&after[1..close.saturating_sub(1).max(1)]);
                return (start + len + close, inner.into_iter().next());
            }
            let ok = if element {
                PSEUDO_ELEMENTS.contains(&name)
            } else {
                PSEUDO.contains(&name)
            };
            let colons = if element { "::" } else { ":" };
            (start + len, (!ok).then(|| format!("{colons}{name}")))
        }
        '.' => {
            let len = ident_len(&text[1..]);
            let name = &text[1..1 + len];
            (
                1 + len,
                (!ROOT_CLASSES.contains(&name)).then(|| format!(".{name}")),
            )
        }
        '#' => {
            let len = ident_len(&text[1..]);
            (1 + len, Some(format!("#{}", &text[1..1 + len])))
        }
        c if c.is_ascii_alphabetic() => {
            let len = ident_len(text);
            (len, Some(text[..len].to_string()))
        }
        _ => (ch.len_utf8(), None),
    }
}

/// The length of `(…)` at the start of `text`, its closing paren included.
fn matching_paren(text: &str) -> usize {
    let mut depth = 0;
    for (at, ch) in text.char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return at + 1;
                }
            }
            _ => {}
        }
    }
    text.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The tokens of [`TOKENS`] that `styles.css` itself declares, with the
    /// default look: the fonts, then the chrome's shapes and the pane headers,
    /// then its corners, the marks and icons on the active ground and the backdrop.
    const STYLESHEET_TOKENS: usize = 55;

    #[test]
    fn the_tokens_are_every_property_the_default_theme_sets() {
        let css = include_str!("../../../tmuxy-ui/public/themes/default.css");
        let mut set: Vec<&str> = css
            .split(|c: char| c.is_whitespace() || c == ';' || c == '{')
            .filter_map(|word| word.strip_suffix(':'))
            .filter(|word| word.starts_with("--"))
            .collect();
        set.sort_unstable();
        set.dedup();
        let theirs = &TOKENS[..TOKENS.len() - STYLESHEET_TOKENS];
        assert_eq!(theirs, set);
    }

    #[test]
    fn the_stylesheet_declares_every_token_a_theme_need_not() {
        let css = include_str!("../../../tmuxy-ui/src/styles.css");
        let root = &css[css.find(":root {").unwrap()..];
        let root = &root[..root.find("\n}").unwrap()];
        for token in &TOKENS[TOKENS.len() - STYLESHEET_TOKENS..] {
            assert!(root.contains(&format!("{token}:")), "{token}");
        }
    }

    #[test]
    fn a_selector_outside_the_contract_is_named_with_its_line() {
        let css = "/* a comment\n with .lines */\n:root.theme-dark {\n  --bg-dark: #000;\n}\n\
                   [data-area=\"status.right\"] > *:hover::after { color: red; }\n\
                   @media (max-width: 600px) {\n  .status-bar span, [data-item^=\"user.\"] { x: y; }\n}\n\
                   @font-face { font-family: x; src: url(a.woff); }\n\
                   [data-class=\"warn\"]:not(.secret) { }\n#app { }\n";
        let found = selector_warnings(css);
        assert_eq!(
            found,
            vec![
                (8, ".status-bar".to_string()),
                (8, "span".to_string()),
                (11, ".secret".to_string()),
                (12, "#app".to_string()),
            ]
        );
    }

    #[test]
    fn every_built_in_theme_keeps_to_the_contract() {
        let dir =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tmuxy-ui/public/themes");
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let css = std::fs::read_to_string(&path).unwrap();
            assert_eq!(selector_warnings(&css), vec![], "{}", path.display());
        }
    }
}
