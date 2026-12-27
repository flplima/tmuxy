//! `[[openers]]`: a file type a plugin shows. `tmuxy open x.csv` runs the
//! opener's command on the file and shows its page with what the command
//! prints as the page's data (`plugins::openers` does it).

use std::collections::HashSet;

use serde::Deserialize;
use toml::Spanned;

use super::report::Report;
use super::ui::page_problem;
use super::{command_problem, runs_on, Platform};

/// Most extensions one opener claims.
pub const MAX_EXTENSIONS: usize = 16;
/// Longest extension, in characters.
pub const MAX_EXTENSION: usize = 16;
/// Extensions tmuxy shows itself: no plugin claims them.
pub const BUILTIN_EXTENSIONS: &[&str] = &["md", "markdown", "html", "htm"];

/// An `[[openers]]` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opener {
    /// Lowercase, no dot.
    pub extensions: Vec<String>,
    /// The page inside the plugin that shows the file.
    pub page: String,
    /// argv, `command[0]` relative to the plugin's root; the file's absolute
    /// path is added as its last argument.
    pub command: Vec<String>,
    pub platforms: Option<Vec<Platform>>,
}

impl Opener {
    pub fn runs_here(&self) -> bool {
        runs_on(&self.platforms)
    }

    pub fn claims(&self, extension: &str) -> bool {
        self.extensions.iter().any(|e| e == extension)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RawOpener {
    extensions: Spanned<Vec<String>>,
    page: Spanned<String>,
    command: Spanned<Vec<String>>,
    #[serde(default)]
    platforms: Option<Spanned<Vec<Platform>>>,
}

fn extension_problem(extension: &str) -> Option<String> {
    let plain = !extension.is_empty()
        && extension.chars().count() <= MAX_EXTENSION
        && extension
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    if !plain {
        return Some(format!(
            "extension {extension:?}: 1 to {MAX_EXTENSION} lowercase letters and digits, no dot"
        ));
    }
    BUILTIN_EXTENSIONS
        .contains(&extension)
        .then(|| format!("extension {extension:?} is shown by tmuxy itself"))
}

pub(super) fn openers(raw: Vec<Spanned<RawOpener>>, report: &mut Report<'_>) -> Vec<Opener> {
    let mut claimed = HashSet::new();
    let mut out = Vec::new();
    for raw in raw {
        let span = raw.span();
        let o = raw.into_inner();
        let span_of = o.extensions.span();
        let extensions = o.extensions.into_inner();
        if extensions.is_empty() || extensions.len() > MAX_EXTENSIONS {
            report.at(
                span_of.clone(),
                format!(
                    "extensions: 1 to {MAX_EXTENSIONS} names, not {}",
                    extensions.len()
                ),
            );
        }
        for extension in &extensions {
            if let Some(problem) = extension_problem(extension) {
                report.at(span_of.clone(), problem);
            } else if !claimed.insert(extension.clone()) {
                report.at(
                    span_of.clone(),
                    format!("extension {extension:?} is claimed by two openers"),
                );
            }
        }
        if let Some(problem) = page_problem(o.page.get_ref()) {
            report.at(o.page.span(), format!("page: {problem}"));
        }
        if let Some(problem) = command_problem(o.command.get_ref()) {
            report.at(o.command.span(), problem);
        }
        if o.platforms.as_ref().is_some_and(|p| p.get_ref().is_empty()) {
            report.at(span, "platforms is empty; leave it out for every platform");
        }
        out.push(Opener {
            extensions,
            page: o.page.into_inner(),
            command: o.command.into_inner(),
            platforms: o.platforms.map(Spanned::into_inner),
        });
    }
    out
}
