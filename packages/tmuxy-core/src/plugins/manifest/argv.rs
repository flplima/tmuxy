//! What a manifest says about a label and a command: the rules every section
//! that has one shares.

/// Whether `c` can hide or forge text on a terminal or in a review: a control
/// character, a bidi override or isolate, a zero-width or invisible format
/// character, a letter that draws as a blank, a tag character. A zero-width
/// joiner and a variation selector make emoji and some scripts, so free text
/// keeps them (`allow_joiners`); a path, argv, pattern or value never needs
/// them.
pub fn is_hostile_char(c: char, allow_joiners: bool) -> bool {
    match c {
        '\u{200D}' | '\u{200C}' | '\u{FE00}'..='\u{FE0F}' => !allow_joiners,
        _ => {
            c.is_control()
                || matches!(c,
                    '\u{00AD}' | '\u{061C}' | '\u{115F}'..='\u{1160}' | '\u{180E}'
                    | '\u{200B}' | '\u{2800}' | '\u{3164}' | '\u{FFA0}'
                    | '\u{200E}'..='\u{200F}' | '\u{2028}'..='\u{202E}'
                    | '\u{2060}'..='\u{206F}' | '\u{FEFF}' | '\u{FFF9}'..='\u{FFFB}'
                    | '\u{E0000}'..='\u{E007F}')
        }
    }
}

/// Whether `text` holds a hostile character (see `is_hostile_char`).
pub fn has_hostile(text: &str, allow_joiners: bool) -> bool {
    text.chars().any(|c| is_hostile_char(c, allow_joiners))
}

/// `text` with every hostile character (joiners included) written as
/// `\u{..}`, so it can be printed on a terminal without moving the cursor,
/// erasing a line or forging one.
pub fn escape_hostile(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if is_hostile_char(c, false) {
            out.push_str(&format!("\\u{{{:x}}}", c as u32));
        } else {
            out.push(c);
        }
    }
    out
}

pub(super) fn is_label(text: &str) -> bool {
    !text.trim().is_empty() && text.chars().count() <= 80 && !has_hostile(text, true)
}

/// A command's program: a relative path inside the plugin, no `..`.
pub(super) fn command_problem(command: &[String]) -> Option<String> {
    let Some(program) = command.first() else {
        return Some("command is empty; it is an argv, e.g. [\"bin/run\"]".into());
    };
    if command.iter().any(|a| has_hostile(a, false)) {
        return Some("command contains a control or invisible character".into());
    }
    let path = std::path::Path::new(program);
    if program.is_empty() || path.is_absolute() {
        return Some(format!(
            "command[0] {program:?} must be a path inside the plugin (e.g. \"bin/run\"), not absolute"
        ));
    }
    if path
        .components()
        .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Some(format!(
            "command[0] {program:?} must stay inside the plugin: no `..` or `.` components"
        ));
    }
    None
}
