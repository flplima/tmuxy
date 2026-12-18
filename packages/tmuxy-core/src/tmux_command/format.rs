//! What tmux does with a format string it expands, beyond reading values.

/// Why tmux could run a command when it expands `format`, if it could: a
/// `#(...)` runs a shell, and the `E:` and `T:` modifiers expand a value as a
/// format again, over a pane title or a path any program can set.
pub fn format_runs_a_command(format: &str) -> Option<&'static str> {
    if format.contains("#(") {
        return Some("a '#(' format runs a shell");
    }
    let reexpands = format.as_bytes().windows(3).any(|w| {
        matches!(w[0], b'{' | b';') && matches!(w[1], b'E' | b'T') && matches!(w[2], b':' | b';')
    });
    reexpands.then_some("the E: and T: formats expand a value again, and a '#(' in it runs a shell")
}
