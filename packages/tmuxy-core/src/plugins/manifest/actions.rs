//! A manifest's `[[actions]]`.

use std::collections::HashSet;

use serde::Deserialize;
use toml::Spanned;

use super::argv::{command_problem, is_label};
use super::report::Report;
use super::sections::LayoutEntry;
use super::tab_rules::{tab_rule, RawTabRule};
use super::{is_valid_name, Action, Dim, Menu, Platform, Size, Surface};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RawAction {
    id: Spanned<String>,
    title: Spanned<String>,
    #[serde(default)]
    menu: Option<Menu>,
    #[serde(default)]
    surface: Surface,
    #[serde(default)]
    size: Option<Spanned<RawSize>>,
    #[serde(default)]
    checked: Option<Spanned<RawTabRule>>,
    #[serde(default)]
    disabled: Option<Spanned<RawTabRule>>,
    command: Spanned<Vec<String>>,
    #[serde(default)]
    platforms: Option<Vec<Platform>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawSize {
    #[serde(default)]
    width: Option<RawDim>,
    #[serde(default)]
    height: Option<RawDim>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum RawDim {
    Cells(i64),
    Text(String),
}

fn parse_dim(raw: &RawDim) -> Result<Dim, String> {
    match raw {
        RawDim::Cells(n) if (1..=1000).contains(n) => Ok(Dim::Cells(*n as u32)),
        RawDim::Cells(n) => Err(format!("{n} cells is out of range (1 to 1000)")),
        RawDim::Text(text) => {
            let pct = text
                .strip_suffix('%')
                .and_then(|n| n.trim().parse::<u32>().ok())
                .filter(|p| (1..=100).contains(p));
            pct.map(Dim::Percent).ok_or_else(|| {
                format!("{text:?} is neither a number of cells nor \"1%\" to \"100%\"")
            })
        }
    }
}

pub(super) fn actions(
    raw: Vec<Spanned<RawAction>>,
    layouts: &[LayoutEntry],
    report: &mut Report<'_>,
) -> Vec<Action> {
    let layout_ids: Vec<String> = layouts.iter().map(|l| l.id.clone()).collect();
    let mut actions = Vec::new();
    let mut seen_ids = HashSet::new();
    for raw_action in raw {
        let action_span = raw_action.span();
        let a = raw_action.into_inner();
        let id = a.id.get_ref().clone();
        if !is_valid_name(&id) {
            report.at(
                a.id.span(),
                format!("action id {id:?}: use lowercase letters, digits and '-' (at most 40)"),
            );
        } else if !seen_ids.insert(id.clone()) {
            report.at(a.id.span(), format!("action id {id:?} is declared twice"));
        }
        if !is_label(a.title.get_ref()) {
            report.at(
                a.title.span(),
                "title must be one line of text, at most 80 characters",
            );
        }
        if let Some(problem) = command_problem(a.command.get_ref()) {
            report.at(a.command.span(), problem);
        }
        let size = a.size.map(|s| {
            let span = s.span();
            let s = s.into_inner();
            if !a.surface.is_floating() {
                report.at(
                    span.clone(),
                    format!(
                        "size applies to the float and popup surfaces, not {}",
                        a.surface.as_str()
                    ),
                );
            }
            let mut dim = |raw: Option<RawDim>| match raw.as_ref().map(parse_dim) {
                None => None,
                Some(Ok(d)) => Some(d),
                Some(Err(message)) => {
                    report.at(span.clone(), format!("size: {message}"));
                    None
                }
            };
            Size {
                width: dim(s.width),
                height: dim(s.height),
            }
        });
        if a.platforms.as_ref().is_some_and(Vec::is_empty) {
            report.at(
                action_span,
                "platforms is empty; leave it out for every platform",
            );
        }
        let on_tab = matches!(a.menu, Some(Menu::App | Menu::Pane));
        let mut rule = |what, raw| tab_rule(what, raw, on_tab, &layout_ids, report);
        actions.push(Action {
            id,
            title: a.title.into_inner(),
            menu: a.menu,
            surface: a.surface,
            size,
            checked: rule("checked", a.checked),
            disabled: rule("disabled", a.disabled),
            command: a.command.into_inner(),
            platforms: a.platforms,
        });
    }
    actions
}
