//! The tmux command-list grammar: how tmux splits what a client sends into
//! commands and words, and the commands tmuxy has a policy for.
//!
//! Every reader of a command list asks this one: readers that tokenize for
//! themselves disagree, and a `movew` inside an `if-shell { }`, or
//! `set-o @tmuxy-…`, becomes a command one reader sees and the next does not.

use std::borrow::Cow;
use std::ops::Range;

use crate::tmux_quote;

mod format;
mod new_tab;

pub use format::format_runs_a_command;
use new_tab::new_tab_in_place_of;
pub use new_tab::NewTab;

/// A tmux command tmuxy has a policy for, with every verb tmux runs it by:
/// its name, its alias, and any prefix of the name no other command shares
/// — tmux runs `resize-w` as `resize-window`.
pub struct TmuxCommand {
    pub name: &'static str,
    pub alias: &'static str,
    /// The shortest prefix of `name` that names no other tmux command.
    pub unique_prefix: &'static str,
}

impl TmuxCommand {
    pub fn named_by(&self, verb: &str) -> bool {
        verb == self.alias || (verb.starts_with(self.unique_prefix) && self.name.starts_with(verb))
    }
}

pub const RESIZE_WINDOW: TmuxCommand = TmuxCommand {
    name: "resize-window",
    alias: "resizew",
    unique_prefix: "resize-w",
};
pub const NEW_WINDOW: TmuxCommand = TmuxCommand {
    name: "new-window",
    alias: "neww",
    unique_prefix: "new-w",
};
pub const SEND_KEYS: TmuxCommand = TmuxCommand {
    name: "send-keys",
    alias: "send",
    unique_prefix: "send-k",
};
pub const RUN_SHELL: TmuxCommand = TmuxCommand {
    name: "run-shell",
    alias: "run",
    unique_prefix: "ru",
};
pub const SET_OPTION: TmuxCommand = TmuxCommand {
    name: "set-option",
    alias: "set",
    unique_prefix: "set-o",
};
pub const SET_WINDOW_OPTION: TmuxCommand = TmuxCommand {
    name: "set-window-option",
    alias: "setw",
    unique_prefix: "set-w",
};
pub const MOVE_WINDOW: TmuxCommand = TmuxCommand {
    name: "move-window",
    alias: "movew",
    unique_prefix: "move-w",
};
pub const SWAP_WINDOW: TmuxCommand = TmuxCommand {
    name: "swap-window",
    alias: "swapw",
    unique_prefix: "swap-w",
};
pub const SWAP_PANE: TmuxCommand = TmuxCommand {
    name: "swap-pane",
    alias: "swapp",
    unique_prefix: "swap-p",
};
pub const SOURCE_FILE: TmuxCommand = TmuxCommand {
    name: "source-file",
    alias: "source",
    unique_prefix: "so",
};
pub const SELECT_WINDOW: TmuxCommand = TmuxCommand {
    name: "select-window",
    alias: "selectw",
    unique_prefix: "select-w",
};
pub const SELECT_PANE: TmuxCommand = TmuxCommand {
    name: "select-pane",
    alias: "selectp",
    unique_prefix: "select-p",
};

/// One command of a list: the bytes it spans (its blocks included), how many
/// `{ … }` blocks it sits in, and its words as written — a block is one word
/// of the command it belongs to.
#[derive(Debug, Clone)]
pub struct Command<'a> {
    pub text: &'a str,
    pub depth: usize,
    words: Vec<&'a str>,
}

impl<'a> Command<'a> {
    pub fn verb(&self) -> &'a str {
        self.words.first().copied().unwrap_or("")
    }

    /// The words after the verb, exactly as written.
    pub fn args(&self) -> &[&'a str] {
        self.words.get(1..).unwrap_or(&[])
    }

    pub fn words(&self) -> &[&'a str] {
        &self.words
    }

    pub fn runs(&self, command: &TmuxCommand) -> bool {
        command.named_by(self.verb())
    }
}

/// A command list read the way tmux's parser reads it.
///
/// The separators are the ones tmux acts on outside quotes — a bare `;`, the
/// frontend's `\;` and a newline, which ends the control-mode line whatever
/// is open — read the way tmux's parser reads quotes: nothing escapes inside
/// single quotes, and a backslash escapes the next character anywhere else.
///
/// An unquoted `{` that starts a word opens a block, a command list of its
/// own, which the matching `}` closes. A `{` glued to a word (`#{pane_id}`)
/// is text to tmux, and so is the `}` that matches it.
///
/// Where tmux's reading is in doubt (a `;` glued to a word or inside a glued
/// brace) this splits: a policy that sees a command too many refuses a
/// command too many, never runs one it did not see.
#[derive(Debug, Clone)]
pub struct CommandList<'a> {
    source: &'a str,
    /// Every command, at every depth, in the order they start.
    commands: Vec<Command<'a>>,
    /// Where each `\;` separator starts.
    escaped_separators: Vec<usize>,
    /// A `;` was glued to the word before it.
    pub glued_separator: bool,
    /// A quote was still open at the end of the list.
    pub unterminated_quote: bool,
}

impl<'a> CommandList<'a> {
    /// Every command of the list, the ones inside `{ … }` blocks included at
    /// any depth: what a policy has to look at.
    pub fn every(&self) -> impl Iterator<Item = &Command<'a>> {
        self.commands.iter()
    }

    pub fn top_level(&self) -> impl Iterator<Item = &Command<'a>> {
        self.commands.iter().filter(|c| c.depth == 0)
    }

    /// Any command, inside a block or not. The keyboard actor prepends
    /// `select-window -t @N \; select-pane -t %N \;` to every bound command,
    /// so a binding arrives as a list whose FIRST command is the pin: a guard
    /// written as `starts_with("<verb>")` never fires once a binding is
    /// pinned. And `if-shell -F 1 { resizew }` runs a `resizew` too.
    pub fn runs(&self, command: &TmuxCommand) -> bool {
        self.every().any(|c| c.runs(command))
    }

    pub fn has_blocks(&self) -> bool {
        self.commands.iter().any(|c| c.depth > 0)
    }

    /// The list with every `\;` separator written as the bare `;` control
    /// mode reads — the frontend joins a pinned binding with `\;`, which is
    /// a separator in a shell or a binding but a literal argument on a
    /// control-mode line. Every other byte is as it came.
    pub fn with_plain_separators(&self) -> Cow<'a, str> {
        if self.escaped_separators.is_empty() {
            return Cow::Borrowed(self.source);
        }
        let mut out = String::with_capacity(self.source.len());
        let mut copied = 0;
        for &at in &self.escaped_separators {
            out.push_str(&self.source[copied..at]);
            out.push(';');
            copied = at + 2;
        }
        out.push_str(&self.source[copied..]);
        Cow::Owned(out)
    }

    /// Rewrite every `new-window` in the list, leaving the commands around
    /// it — the keyboard actor's window/pane pin — in place.
    ///
    /// Keeping the pin matters beyond the crash. The untargeted `splitw`
    /// splits the queue's current pane, so the pin ahead of it is what makes
    /// the new tab come from the window the user is actually looking at
    /// rather than whichever one tmux last considered current.
    ///
    /// A `new-window` inside a `{ … }` block (a conditional binding, a menu
    /// item) crashes tmux just the same when it runs, so it is rewritten in
    /// place and the block keeps its shape: the binding still opens a window.
    ///
    /// `None` when the list runs no `new-window`.
    pub fn rewrite_new_window(&self, size: Option<(u32, u32)>) -> Option<String> {
        if !self.runs(&NEW_WINDOW) {
            return None;
        }
        let rewrite = |command: &Command| new_tab_in_place_of(command, size);
        let span = |c: &Command| {
            let start = c.text.as_ptr() as usize - self.source.as_ptr() as usize;
            start..start + c.text.len()
        };
        let parts: Vec<String> = self
            .top_level()
            .map(|top| {
                if top.runs(&NEW_WINDOW) {
                    return rewrite(top);
                }
                let top_span = span(top);
                let mut out = String::new();
                let mut copied = top_span.start;
                for inner in self.every().filter(|c| c.depth > 0) {
                    let inner_span = span(inner);
                    // Sorted by start: a command inside one already rewritten
                    // starts before `copied`, and goes with it.
                    let inside = inner_span.start >= copied && inner_span.end <= top_span.end;
                    if inside && inner.runs(&NEW_WINDOW) {
                        out.push_str(&self.source[copied..inner_span.start]);
                        out.push_str(&format!(" {} ", rewrite(inner)));
                        copied = inner_span.end;
                    }
                }
                out.push_str(&self.source[copied..top_span.end]);
                out.trim().to_string()
            })
            .collect();
        Some(parts.join(" ; "))
    }
}

impl CommandList<'_> {
    /// Every `select-window` aimed at a window id (`-t @N`), with the id
    /// pinned to `session` (`-t '<session>:@N'`), wherever it sits in the
    /// list. `session` is a target tmux reads as one session: its id (`$3`),
    /// or a whole name (`=work`).
    ///
    /// tmux resolves a bare window id to the session that holds the window
    /// and was active last, never to the client's own: in a session group
    /// (the desktop's second window is `<base>+2`) every member holds every
    /// window, so a tab picked in one window moved whichever member had been
    /// touched last — often the other window's. A select is the only command
    /// whose effect is a session's (its current window); the rest act on the
    /// window or pane, which every member shares.
    ///
    /// `None` when the list selects no window by id, or there is no session.
    /// The caller is the monitor (`MonitorCore::command`), which knows the
    /// client's session as tmux last said it is: a name the host was given at
    /// attach goes stale on a rename, and `=old:@N` is no session at all.
    pub fn pin_window_selects_to(&self, session: &str) -> Option<String> {
        if session.is_empty() {
            return None;
        }
        let mut ids: Vec<Range<usize>> = Vec::new();
        for command in self.every().filter(|c| c.runs(&SELECT_WINDOW)) {
            let mut args = command.args().iter().copied().peekable();
            while let Some(flag) = args.next_if(|word| word.starts_with('-') && word.len() > 1) {
                if flag == "--" {
                    break;
                }
                // tmux's getopt: `-t` may end a cluster (`-Tt @3`).
                if flag.ends_with('t') {
                    if let Some(target) = args.next().filter(|t| is_window_id(t)) {
                        let start = target.as_ptr() as usize - self.source.as_ptr() as usize;
                        ids.push(start..start + target.len());
                    }
                }
            }
        }
        if ids.is_empty() {
            return None;
        }
        ids.sort_by_key(|id| id.start);
        let mut out = String::with_capacity(self.source.len() + ids.len() * session.len());
        let mut copied = 0;
        for id in ids {
            out.push_str(&self.source[copied..id.start]);
            out.push_str(&tmux_quote(&format!(
                "{session}:{}",
                &self.source[id.clone()]
            )));
            copied = id.end;
        }
        out.push_str(&self.source[copied..]);
        Some(out)
    }
}

/// `@N`: a window by its id, as the UI names every tab.
fn is_window_id(word: &str) -> bool {
    word.strip_prefix('@')
        .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

pub fn parse(list: &str) -> CommandList<'_> {
    #[derive(PartialEq)]
    enum Quote {
        None,
        Single,
        Double,
    }
    /// A block being read (the list itself is the outermost): where its
    /// current command starts, its words so far, where the word being read
    /// starts, and how many glued braces are open in it.
    struct Block {
        start: usize,
        words: Vec<Range<usize>>,
        word: Option<usize>,
        glued: usize,
    }
    impl Block {
        fn at(start: usize) -> Self {
            Block {
                start,
                words: Vec::new(),
                word: None,
                glued: 0,
            }
        }
        fn end_word(&mut self, end: usize) {
            if let Some(start) = self.word.take() {
                self.words.push(start..end);
            }
        }
        fn begin_word(&mut self, at: usize) {
            self.word.get_or_insert(at);
        }
    }
    fn end_command<'a>(
        source: &'a str,
        blocks: &mut [Block],
        found: &mut Vec<Command<'a>>,
        end: usize,
    ) {
        let depth = blocks.len().saturating_sub(1);
        if let Some(block) = blocks.last_mut() {
            block.end_word(end);
            let words: Vec<&str> = block.words.drain(..).map(|w| &source[w]).collect();
            if !words.is_empty() {
                found.push(Command {
                    text: &source[block.start..end],
                    depth,
                    words,
                });
            }
        }
    }

    let mut found = Vec::new();
    let mut escaped_separators = Vec::new();
    let mut glued_separator = false;
    let mut blocks = vec![Block::at(0)];
    let mut quote = Quote::None;
    let mut chars = list.char_indices().peekable();

    while let Some((i, c)) = chars.next() {
        let top = blocks.len() - 1;
        match (&quote, c) {
            (_, '\n') => {
                quote = Quote::None;
                while !blocks.is_empty() {
                    end_command(list, &mut blocks, &mut found, i);
                    blocks.pop();
                }
                blocks.push(Block::at(i + 1));
            }
            (Quote::None, ';') => {
                glued_separator |= blocks[top].word.is_some();
                end_command(list, &mut blocks, &mut found, i);
                blocks[top].start = i + 1;
            }
            (Quote::None, '\\') if chars.peek().map(|&(_, next)| next) == Some(';') => {
                chars.next();
                end_command(list, &mut blocks, &mut found, i);
                escaped_separators.push(i);
                blocks[top].start = i + 2;
            }
            (Quote::None | Quote::Double, '\\') => {
                blocks[top].begin_word(i);
                if chars.peek().is_some_and(|&(_, next)| next != '\n') {
                    chars.next();
                }
            }
            (Quote::None, '{') if blocks[top].word.is_none() => {
                blocks[top].begin_word(i);
                blocks.push(Block::at(i + 1));
            }
            (Quote::None, '{') => blocks[top].glued += 1,
            (Quote::None, '}') if blocks[top].glued > 0 => blocks[top].glued -= 1,
            (Quote::None, '}') if top > 0 => {
                end_command(list, &mut blocks, &mut found, i);
                blocks.pop();
                if let Some(parent) = blocks.last_mut() {
                    parent.end_word(i + 1);
                }
            }
            (Quote::None, '\'') => {
                blocks[top].begin_word(i);
                quote = Quote::Single;
            }
            (Quote::None, '"') => {
                blocks[top].begin_word(i);
                quote = Quote::Double;
            }
            (Quote::Single, '\'') | (Quote::Double, '"') => quote = Quote::None,
            (Quote::None, ' ' | '\t' | '\r') => blocks[top].end_word(i),
            (Quote::None, _) => blocks[top].begin_word(i),
            _ => {}
        }
    }
    let unterminated_quote = quote != Quote::None;
    while !blocks.is_empty() {
        end_command(list, &mut blocks, &mut found, list.len());
        blocks.pop();
    }
    found.sort_by_key(|c| c.text.as_ptr() as usize);
    CommandList {
        source: list,
        commands: found,
        escaped_separators,
        glued_separator,
        unterminated_quote,
    }
}

/// The text one tmux word stands for: its single-quoted, double-quoted and
/// backslash-escaped pieces joined, as tmux's parser joins them. `None` for
/// a word whose text tmux works out at run time (a `$VARIABLE`, a leading
/// `~`, a `{ … }` block) or that never closes its quote.
pub fn unquote(word: &str) -> Option<String> {
    if word.starts_with('~') || word.starts_with('{') {
        return None;
    }
    let mut out = String::with_capacity(word.len());
    let mut chars = word.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\'' => loop {
                match chars.next()? {
                    '\'' => break,
                    c => out.push(c),
                }
            },
            '"' => loop {
                match chars.next()? {
                    '"' => break,
                    '\\' => out.push(escaped(&mut chars)?),
                    '$' => return None,
                    c => out.push(c),
                }
            },
            '\\' => out.push(escaped(&mut chars)?),
            '$' => return None,
            c => out.push(c),
        }
    }
    Some(out)
}

/// The character a backslash escape stands for, as tmux's parser reads them
/// (`\e` is an escape, `\s` a space). An octal escape (`\101`) is three
/// digits, the first below 4, and one byte, which only an ASCII one makes a
/// character of on its own; tmux refuses a `\4`–`\7`, so it reads as nothing.
fn escaped(chars: &mut std::iter::Peekable<std::str::Chars>) -> Option<char> {
    let c = chars.next()?;
    if !c.is_digit(8) {
        return Some(match c {
            'a' => '\x07',
            'b' => '\x08',
            'e' => '\x1b',
            'f' => '\x0c',
            'n' => '\n',
            'r' => '\r',
            's' => ' ',
            't' => '\t',
            'v' => '\x0b',
            c => c,
        });
    }
    let mut value = c.to_digit(4)?;
    for _ in 0..2 {
        value = value * 8 + chars.next()?.to_digit(8)?;
    }
    char::from_u32(value).filter(char::is_ascii)
}

#[cfg(test)]
mod tests;
