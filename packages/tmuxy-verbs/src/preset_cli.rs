//! `tmuxy preset`: the looks plugins ship (docs/PLUGINS-UI.md). `apply`
//! shows what changes, area by area, then writes the state layer (what the
//! app's own Hide writes) and selects the theme; `export` writes a plugin
//! from the look you have now.

use std::path::PathBuf;

use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::presets::{self, AreaChange, Plan};
use tmuxy_core::plugins::registry::Registry;
use tmuxy_core::plugins::ui::layers_of;
use tmuxy_core::plugins::PluginError;

use crate::cli_json::{self, Answer, EXIT_FAILED, EXIT_TARGET};

#[derive(clap::Args, Debug)]
pub struct PresetArgs {
    #[command(subcommand)]
    verb: PresetVerb,
    /// Answer in JSON.
    #[arg(long, global = true)]
    json: bool,
}

#[derive(clap::Subcommand, Debug)]
enum PresetVerb {
    /// Every preset the installed plugins ship: plugin, id, title, theme.
    List,
    /// Apply a preset (<plugin>:<id>): print what changes in each area,
    /// then write it as the app's own changes (tmuxy ui reset undoes it) and
    /// select its theme. What ui.toml or tmuxy.conf sets is left alone, and
    /// named.
    Apply {
        target: String,
        /// Print what would change; write nothing.
        #[arg(long)]
        dry_run: bool,
    },
    /// Write a plugin, tmuxy-<name>/, holding the layout you have now (less
    /// the defaults) and your theme as a preset.
    Export {
        name: String,
        /// Where to write it (default: the current directory).
        #[arg(long, value_name = "DIR")]
        dir: Option<PathBuf>,
    },
}

pub fn run(args: PresetArgs) {
    let answer = Answer::new(args.json);
    let layout = Layout::current();
    let registry = match Registry::load(&layout) {
        Ok(registry) => registry,
        Err(e) => answer.exit(EXIT_FAILED, &format!("preset: {e}")),
    };
    match args.verb {
        PresetVerb::List => list(&registry, &answer),
        PresetVerb::Apply { target, dry_run } => {
            apply(&layout, &registry, &answer, &target, dry_run)
        }
        PresetVerb::Export { name, dir } => {
            let parent = dir.unwrap_or_else(|| PathBuf::from("."));
            match presets::export(&layout, &registry, &name, &parent) {
                Ok(done) => {
                    let mut text = format!("Wrote {}", done.dir.display());
                    for note in &done.notes {
                        text.push_str(&format!("\nNote: {note}"));
                    }
                    text.push_str(&format!(
                        "\nCheck it: tmuxy plugin check {}",
                        done.dir.display()
                    ));
                    let fields = [
                        ("path", cli_json::string(&done.dir.display().to_string())),
                        ("theme", json(&done.theme)),
                        ("depends", json(&done.depends)),
                        ("notes", json(&done.notes)),
                    ];
                    answer.done(&fields, &text);
                }
                Err(e) => answer.exit(code(&e), &format!("preset export: {e}")),
            }
        }
    }
}

fn json<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "null".into())
}

fn code(e: &PluginError) -> i32 {
    match e {
        PluginError::NotFound(_) => EXIT_TARGET,
        _ => EXIT_FAILED,
    }
}

fn list(registry: &Registry, answer: &Answer) {
    let rows: Vec<serde_json::Value> = registry
        .plugins
        .iter()
        .filter(|p| p.manifest.runs_here())
        .flat_map(|p| {
            p.manifest.presets.iter().map(|preset| {
                serde_json::json!({
                    "plugin": p.name,
                    "id": preset.id,
                    "title": preset.title,
                    "theme": p.manifest.preset_theme(preset),
                })
            })
        })
        .collect();
    if answer.is_json() {
        println!("{}", serde_json::Value::Array(rows));
        return;
    }
    if rows.is_empty() {
        println!("No installed plugin ships a preset.");
    }
    for row in &rows {
        let theme = row["theme"]
            .as_str()
            .map(|t| format!("  (theme {t})"))
            .unwrap_or_default();
        println!(
            "{}:{}  {}{theme}",
            row["plugin"].as_str().unwrap_or_default(),
            row["id"].as_str().unwrap_or_default(),
            row["title"].as_str().unwrap_or_default()
        );
    }
}

fn apply(layout: &Layout, registry: &Registry, answer: &Answer, target: &str, dry_run: bool) {
    let (plugin, preset) = match presets::find(registry, target) {
        Ok(found) => found,
        Err(e) => answer.exit(code(&e), &format!("preset apply: {e}")),
    };
    let plan = presets::plan(layout, &layers_of(registry), plugin, preset);
    if !dry_run {
        if let Err(e) = presets::apply(layout, &plan) {
            answer.exit(EXIT_FAILED, &format!("preset apply: {e}"));
        }
    }
    let said = match dry_run {
        true => format!("Dry run: {target} would change the above; nothing written"),
        false => format!("Applied {target}; `tmuxy ui reset` undoes it"),
    };
    let fields = [
        ("dryRun", dry_run.to_string()),
        ("areas", json(&plan.areas)),
        ("theme", json(&plan.theme)),
        ("pinned", json(&plan.pinned)),
    ];
    answer.done(&fields, &format!("{}{said}", plan_text(&plan)));
}

/// Each area that changes, what it held and what it will hold; the theme;
/// what is left alone.
fn plan_text(plan: &Plan) -> String {
    let mut out = String::new();
    let ids = |list: &[String]| match list {
        [] => "(built-in default)".to_string(),
        ids => ids.join(", "),
    };
    for AreaChange {
        area,
        before,
        after,
    } in &plan.areas
    {
        out.push_str(&format!(
            "{area}\n  - {}\n  + {}\n",
            ids(before),
            ids(after)
        ));
    }
    if plan.areas.is_empty() {
        out.push_str("No area changes.\n");
    }
    if let Some(theme) = &plan.theme {
        out.push_str(&format!("theme  {theme}\n"));
    }
    if !plan.pinned.is_empty() {
        out.push_str(&format!(
            "left alone, set by you: {}\n",
            plan.pinned.join(", ")
        ));
    }
    out
}
