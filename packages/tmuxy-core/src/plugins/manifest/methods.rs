//! `[[methods]]`: a command a plugin declares for one of its pages, run once
//! per call with the call's arguments on stdin (`plugins::methods` runs them).

use std::collections::HashSet;

use serde::Deserialize;
use toml::Spanned;

use super::super::is_valid_name;
use super::report::Report;
use super::ui::page_problem;
use super::{command_problem, is_label, runs_on, Platform};

/// Most arguments one method declares.
pub const MAX_ARGS: usize = 16;
/// Longest argument name, in characters.
pub const MAX_ARG_NAME: usize = 40;

/// What an argument's value may be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArgType {
    String,
    Number,
    Boolean,
    /// Any JSON value.
    Json,
}

impl ArgType {
    pub fn as_str(self) -> &'static str {
        match self {
            ArgType::String => "string",
            ArgType::Number => "number",
            ArgType::Boolean => "boolean",
            ArgType::Json => "json",
        }
    }

    fn parse(text: &str) -> Option<ArgType> {
        [
            ArgType::String,
            ArgType::Number,
            ArgType::Boolean,
            ArgType::Json,
        ]
        .into_iter()
        .find(|t| t.as_str() == text)
    }

    /// Whether `value` is of this type.
    pub fn accepts(self, value: &serde_json::Value) -> bool {
        match self {
            ArgType::String => value.is_string(),
            ArgType::Number => value.is_number(),
            ArgType::Boolean => value.is_boolean(),
            ArgType::Json => true,
        }
    }
}

/// One declared argument: `name = "string"` or `name = "string?"`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MethodArg {
    pub name: String,
    pub kind: ArgType,
    /// May be left out of a call.
    pub optional: bool,
}

impl MethodArg {
    /// `name: type`, with a `?` after the type when it may be left out.
    pub fn describe(&self) -> String {
        let mark = if self.optional { "?" } else { "" };
        format!("{}: {}{mark}", self.name, self.kind.as_str())
    }
}

/// A `[[methods]]` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Method {
    /// The page inside the plugin the method belongs to.
    pub page: String,
    pub name: String,
    pub title: Option<String>,
    /// By name.
    pub args: Vec<MethodArg>,
    /// argv, `command[0]` relative to the plugin's root.
    pub command: Vec<String>,
    pub platforms: Option<Vec<Platform>>,
}

impl Method {
    pub fn runs_here(&self) -> bool {
        runs_on(&self.platforms)
    }

    /// `name(arg: type, other: type?)`.
    pub fn signature(&self) -> String {
        let args: Vec<String> = self.args.iter().map(MethodArg::describe).collect();
        format!("{}({})", self.name, args.join(", "))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RawMethod {
    page: Spanned<String>,
    name: Spanned<String>,
    #[serde(default)]
    title: Option<Spanned<String>>,
    #[serde(default)]
    args: Option<Spanned<toml::Table>>,
    command: Spanned<Vec<String>>,
    #[serde(default)]
    platforms: Option<Spanned<Vec<Platform>>>,
}

fn arg_name_problem(name: &str) -> Option<String> {
    let ok = !name.is_empty()
        && name.chars().count() <= MAX_ARG_NAME
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    (!ok).then(|| {
        format!("argument name {name:?}: letters, digits, '_' and '-' (at most {MAX_ARG_NAME})")
    })
}

fn args(raw: Option<Spanned<toml::Table>>, report: &mut Report<'_>) -> Vec<MethodArg> {
    let Some(table) = raw else {
        return Vec::new();
    };
    let span = table.span();
    let table = table.into_inner();
    if table.len() > MAX_ARGS {
        report.at(
            span.clone(),
            format!(
                "{} arguments; a method takes at most {MAX_ARGS}",
                table.len()
            ),
        );
    }
    let mut out = Vec::new();
    for (name, value) in table {
        if let Some(problem) = arg_name_problem(&name) {
            report.at(span.clone(), problem);
            continue;
        }
        let text = value.as_str().unwrap_or_default();
        let (type_name, optional) = match text.strip_suffix('?') {
            Some(base) => (base, true),
            None => (text, false),
        };
        match ArgType::parse(type_name) {
            Some(kind) => out.push(MethodArg {
                name,
                kind,
                optional,
            }),
            None => report.at(
                span.clone(),
                format!(
                    "argument {name:?}: {value} is not a type; use \"string\", \"number\", \"boolean\" or \"json\", with a trailing ? when it may be left out"
                ),
            ),
        }
    }
    out
}

pub(super) fn methods(raw: Vec<Spanned<RawMethod>>, report: &mut Report<'_>) -> Vec<Method> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in raw {
        let span = raw.span();
        let m = raw.into_inner();
        if let Some(problem) = page_problem(m.page.get_ref()) {
            report.at(m.page.span(), format!("page: {problem}"));
        }
        let name = m.name.get_ref().clone();
        if !is_valid_name(&name) {
            report.at(
                m.name.span(),
                format!("method name {name:?}: use lowercase letters, digits and '-' (at most 40)"),
            );
        } else if !seen.insert((m.page.get_ref().clone(), name.clone())) {
            report.at(
                m.name.span(),
                format!(
                    "method {name:?} is declared twice for page {:?}",
                    m.page.get_ref()
                ),
            );
        }
        if let Some(title) = &m.title {
            if !is_label(title.get_ref()) {
                report.at(
                    title.span(),
                    "title must be one line of text, at most 80 characters",
                );
            }
        }
        if let Some(problem) = command_problem(m.command.get_ref()) {
            report.at(m.command.span(), problem);
        }
        if m.platforms.as_ref().is_some_and(|p| p.get_ref().is_empty()) {
            report.at(span, "platforms is empty; leave it out for every platform");
        }
        out.push(Method {
            page: m.page.into_inner(),
            name,
            title: m.title.map(Spanned::into_inner),
            args: args(m.args, report),
            command: m.command.into_inner(),
            platforms: m.platforms.map(Spanned::into_inner),
        });
    }
    out
}
