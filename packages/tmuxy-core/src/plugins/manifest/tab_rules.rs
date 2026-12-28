//! An action's `checked` and `disabled`: what of the tab it is about has its
//! menu item checked, or greyed out.

use serde::{Deserialize, Serialize};
use toml::Spanned;

use super::is_valid_name;
use super::report::Report;
use crate::tab_state::is_value;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RawTabRule {
    #[serde(default)]
    state: Option<String>,
    #[serde(default)]
    is: Option<String>,
    #[serde(default)]
    layout: Option<String>,
}

/// True of a tab whose `@tmuxy-tab-state` has the plugin's key `state` (with
/// the value `is`, or any when left out), or that asks for its `layout`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum TabRule {
    State {
        state: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        is: Option<String>,
    },
    Layout {
        layout: String,
    },
}

/// `raw` checked; `layouts` are the ids the manifest declares.
pub(super) fn tab_rule(
    what: &str,
    raw: Option<Spanned<RawTabRule>>,
    in_a_tab_menu: bool,
    layouts: &[String],
    report: &mut Report<'_>,
) -> Option<TabRule> {
    let raw = raw?;
    let span = raw.span();
    let mut wrong = |why: String| {
        report.at(span.clone(), format!("{what}: {why}"));
        None
    };
    if !in_a_tab_menu {
        return wrong("only for an action with menu \"app\" or \"pane\"".into());
    }
    match raw.into_inner() {
        RawTabRule {
            state: Some(state),
            is,
            layout: None,
        } => {
            if !is_valid_name(&state) {
                return wrong(format!("state {state:?} is not a key"));
            }
            if let Some(is) = is.as_ref().filter(|is| !is_value(is)) {
                return wrong(format!("is {is:?} is no value a tab can hold"));
            }
            Some(TabRule::State { state, is })
        }
        RawTabRule {
            state: None,
            is: None,
            layout: Some(layout),
        } => {
            if !layouts.contains(&layout) {
                return wrong(format!("no [[layouts]] entry {layout:?}"));
            }
            Some(TabRule::Layout { layout })
        }
        _ => wrong("either state, with is or not, or layout".into()),
    }
}
