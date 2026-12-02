//! `tmuxy ui`: the layout of the menus, bars and panels
//! (docs/CUSTOMIZATION.md). The reads merge every layer; the edits write the
//! state layer only, refuse what `ui.toml` sets, and every running app
//! pushes the new layout to its clients within a second.

use tmuxy_core::paths::{Layout, UI_FILE};
use tmuxy_core::ui_layout::{self, Edit, EditError, Position, ResolvedLayout};

use crate::cli_json::{self, Answer, EXIT_FAILED, EXIT_TARGET};

#[derive(clap::Args, Debug)]
pub struct UiArgs {
    #[command(subcommand)]
    verb: UiVerb,
    /// Answer in JSON.
    #[arg(long, global = true)]
    json: bool,
}

#[derive(clap::Subcommand, Debug)]
enum UiVerb {
    /// The resolved layout: every area's items, in order. An empty area is
    /// drawn by tmuxy's built-in default.
    Show {
        /// Name the layer that set each id and key: ui.defaults.toml, state
        /// (the app's own changes) or ui.toml.
        #[arg(long)]
        origin: bool,
    },
    /// Every item: its id, kind, the layer that defined it and the areas it
    /// is in.
    Items,
    /// The JSON Schema of a layout file (ui.toml), generated from the code.
    Schema,
    /// Take an item out of an area, or with no --area out of every area.
    /// Refused for an item ui.toml sets.
    Hide {
        item: String,
        #[arg(long)]
        area: Option<String>,
    },
    /// Undo a hide: the item comes back where it was, or into --area.
    Unhide {
        item: String,
        #[arg(long)]
        area: Option<String>,
    },
    /// Put an item into an area (last, unless placed), out of every other.
    Move {
        item: String,
        #[arg(long)]
        area: String,
        /// Just before this item.
        #[arg(long, conflicts_with_all = ["after", "first"])]
        before: Option<String>,
        /// Just after this item.
        #[arg(long, conflicts_with = "first")]
        after: Option<String>,
        /// First in the area.
        #[arg(long)]
        first: bool,
    },
    /// Forget the app's own changes to the layout (hide, unhide, move), for
    /// one area or all of them. ui.toml is left alone.
    Reset { area: Option<String> },
}

pub fn run(args: UiArgs) {
    let layout = Layout::current();
    let answer = Answer::new(args.json);
    match args.verb {
        UiVerb::Show { origin } => show(&layout, &answer, origin),
        UiVerb::Items => items(&layout, &answer),
        UiVerb::Schema => print!("{}", ui_layout::schema()),
        UiVerb::Hide { item, area } => {
            let text = format!("Hid {item} {}", from_where(area.as_deref()));
            change(&layout, &answer, Edit::Hide { id: item, area }, &text);
        }
        UiVerb::Unhide { item, area } => {
            let text = format!("Showed {item} again");
            change(&layout, &answer, Edit::Unhide { id: item, area }, &text);
        }
        UiVerb::Move {
            item,
            area,
            before,
            after,
            first,
        } => {
            let position = match (before, after) {
                (Some(x), _) => Position::Before(x),
                (_, Some(x)) => Position::After(x),
                _ if first => Position::First,
                _ => Position::Last,
            };
            let text = format!("Moved {item} to {area}");
            let edit = Edit::Move {
                id: item,
                area,
                position,
            };
            change(&layout, &answer, edit, &text);
        }
        UiVerb::Reset { area } => {
            let text = match &area {
                Some(area) => format!("Forgot the app's changes to {area}"),
                None => "Forgot the app's changes to the layout".to_string(),
            };
            change(&layout, &answer, Edit::Reset { area }, &text);
        }
    }
}

fn from_where(area: Option<&str>) -> String {
    area.map_or("from every area".to_string(), |area| format!("from {area}"))
}

/// Why `ui.toml` was left out, said once on stderr (text) or as `error`.
fn user_error(layout: &Layout, loaded: &ui_layout::Loaded) -> Option<String> {
    let problem = loaded.user_error.as_ref()?;
    let line = problem.line.map(|l| format!(":{l}")).unwrap_or_default();
    Some(format!(
        "{}{line}: {}; shown without it",
        layout.path(&UI_FILE).display(),
        problem.message
    ))
}

fn show(layout: &Layout, answer: &Answer, origin: bool) {
    let loaded = ui_layout::load(layout);
    let error = user_error(layout, &loaded);
    if answer.is_json() {
        let mut value = loaded.layout.to_json(origin);
        value["error"] = error.map_or(serde_json::Value::Null, serde_json::Value::String);
        println!("{value}");
        return;
    }
    if let Some(error) = error {
        eprintln!("Warning: {error}");
    }
    print!("{}", show_text(&loaded.layout, origin));
}

fn show_text(layout: &ResolvedLayout, origin: bool) -> String {
    let width = layout
        .areas
        .iter()
        .map(|(area, _)| area.len())
        .max()
        .unwrap_or(0);
    let mut out = String::new();
    for (area, list) in &layout.areas {
        let ids: Vec<String> = list
            .iter()
            .map(|placed| match origin {
                true => format!("{} [{}]", placed.id, placed.origin.label()),
                false => placed.id.clone(),
            })
            .collect();
        let shown = if ids.is_empty() {
            "(built-in default)".to_string()
        } else {
            ids.join(", ")
        };
        let pinned = if layout.pinned_areas.contains(*area) {
            "  (set in ui.toml)"
        } else {
            ""
        };
        out.push_str(&format!("{area:width$}  {shown}{pinned}\n"));
    }
    out
}

fn items(layout: &Layout, answer: &Answer) {
    let loaded = ui_layout::load(layout);
    let current = &loaded.layout;
    if answer.is_json() {
        let rows: Vec<serde_json::Value> = current
            .items
            .iter()
            .map(|(id, item)| {
                serde_json::json!({
                    "id": id,
                    "kind": item.kind.as_str(),
                    "source": item.defined_by,
                    "areas": current.areas_of(id),
                    "pinned": current.pinned.contains(id),
                })
            })
            .collect();
        println!("{}", serde_json::Value::Array(rows));
        return;
    }
    if let Some(error) = user_error(layout, &loaded) {
        eprintln!("Warning: {error}");
    }
    if current.items.is_empty() {
        println!("No items: every area draws its built-in default.");
        return;
    }
    for (id, item) in &current.items {
        let areas = current.areas_of(id).join(", ");
        println!(
            "{id}  {}  {}  {}",
            item.kind.as_str(),
            item.defined_by.label(),
            if areas.is_empty() { "-" } else { &areas }
        );
    }
}

fn change(layout: &Layout, answer: &Answer, edit: Edit, text: &str) {
    match ui_layout::edit(layout, edit) {
        Ok(_) => answer.done(
            &[(
                "file",
                cli_json::string(&layout.state_file().display().to_string()),
            )],
            text,
        ),
        Err(e) => {
            let code = match e {
                EditError::UnknownItem(_) | EditError::UnknownArea(_) => EXIT_TARGET,
                EditError::Pinned(_) | EditError::Refused(_) | EditError::Io(_) => EXIT_FAILED,
            };
            answer.exit(code, &format!("ui: {e}"));
        }
    }
}
