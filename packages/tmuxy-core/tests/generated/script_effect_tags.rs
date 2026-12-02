//! The UI's script-effect marks (`tmux_compat`): a module of their own, so
//! the other generated values can grow without touching them.

use std::fmt::Write as _;

use super::quoted;

/// The marks a tmuxy script run carries ahead of its shell command, by the
/// effect each names: what the UI writes and reads back.
pub fn typescript(out: &mut String) {
    let _ = writeln!(
        out,
        "\n/** What a script run that settles or re-lists is marked with (`tmux_compat::SETTLE_TAG`, `RELIST_TAG`). */\n\
         export const SCRIPT_EFFECT_TAGS = {{"
    );
    for tag in [
        tmuxy_core::tmux_compat::SETTLE_TAG,
        tmuxy_core::tmux_compat::RELIST_TAG,
    ] {
        let effect = tag.split_once('=').map_or(tag, |(_, effect)| effect);
        // Quoted only where a key must be, as prettier writes it.
        let key = if effect
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            effect.to_string()
        } else {
            quoted(effect)
        };
        let _ = writeln!(out, "  {key}: {},", quoted(tag));
    }
    out.push_str("} as const;\n");
}
