//! What a manifest says about a label and a command: the rules every section
//! that has one shares.

pub(super) fn is_label(text: &str) -> bool {
    !text.trim().is_empty() && text.chars().count() <= 80 && !text.chars().any(char::is_control)
}

/// A command's program: a relative path inside the plugin, no `..`.
pub(super) fn command_problem(command: &[String]) -> Option<String> {
    let Some(program) = command.first() else {
        return Some("command is empty; it is an argv, e.g. [\"bin/run\"]".into());
    };
    if command.iter().any(|a| a.contains('\0')) {
        return Some("command contains a NUL byte".into());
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
