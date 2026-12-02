//! `tmuxy ui set` and `tmuxy ui explain`: the values of the dynamic items
//! (docs/CUSTOMIZATION.md, "Dynamic content"). `set` writes the pushed
//! values file, which every running app reads within a second; `explain`
//! reads it back beside the runs the app recorded.

use serde_json::{json, Value};
use tmuxy_core::paths::{Layout, UI_VALUES};
use tmuxy_core::ui_layout::{self, ItemValue, Kind, RunRecord};

use crate::cli_json::{self, Answer, EXIT_FAILED, EXIT_TARGET, EXIT_USAGE};

#[derive(clap::Args, Debug)]
pub struct SetArgs {
    /// A `text` or `exec` item (`tmuxy ui items` lists them).
    item: String,
    /// What the item shows. Empty hides it.
    #[arg(long)]
    text: Option<String>,
    /// Shown on hover.
    #[arg(long)]
    tooltip: Option<String>,
    /// One word of a-z, 0-9 and -, set as the item's data-class for a theme.
    #[arg(long)]
    class: Option<String>,
    /// 0 to 100, for a theme that draws the item as a meter.
    #[arg(long, value_parser = clap::value_parser!(u8).range(0..=100))]
    percentage: Option<u8>,
    /// Forget the pushed value: the item shows what tmux or its command
    /// gives it again.
    #[arg(long, conflicts_with_all = ["text", "tooltip", "class", "percentage"])]
    clear: bool,
}

pub(super) fn set(layout: &Layout, answer: &Answer, args: SetArgs) {
    let loaded = tmuxy_core::plugins::ui::load(layout);
    if let Some(problem) = ui_layout::push_problem(&loaded.layout, &args.item) {
        answer.exit(EXIT_TARGET, &format!("ui set: {problem}"));
    }
    if let Some(class) = args.class.as_deref().filter(|c| !ui_layout::class_ok(c)) {
        answer.exit(
            EXIT_USAGE,
            &format!("ui set: `{class}` is not a class: one word of a-z, 0-9 and -"),
        );
    }
    let value = (!args.clear).then(|| ItemValue {
        text: args.text.unwrap_or_default(),
        tooltip: args.tooltip,
        class: args.class,
        percentage: args.percentage,
        rows: None,
    });
    let text = match &value {
        Some(value) => format!("{} shows {:?}", args.item, value.text),
        None => format!("Cleared {}", args.item),
    };
    match ui_layout::push(layout, &args.item, value) {
        Ok(()) => answer.done(
            &[(
                "file",
                cli_json::string(&layout.path(&UI_VALUES).display().to_string()),
            )],
            &text,
        ),
        Err(e) => answer.exit(
            EXIT_FAILED,
            &format!("ui set: cannot write the values: {e}"),
        ),
    }
}

/// One dynamic item, as `explain` reports it.
struct Row {
    id: String,
    kind: Kind,
    source: &'static str,
    areas: Vec<&'static str>,
    format: Option<String>,
    run: Option<RunRecord>,
}

fn rows(layout: &Layout) -> Vec<Row> {
    let loaded = tmuxy_core::plugins::ui::load(layout);
    let current = &loaded.layout;
    let mut runs = ui_layout::read_runs(layout);
    let pushed = ui_layout::read_pushed(layout);
    current
        .items
        .iter()
        .filter(|(_, item)| matches!(item.kind, Kind::Text | Kind::Exec))
        .map(|(id, item)| {
            let mut run = runs.remove(id);
            if let (None, Some(value)) = (&run, pushed.get(id)) {
                run = Some(RunRecord {
                    value: Some(value.clone()),
                    source: Some("pushed".to_string()),
                    ..RunRecord::default()
                });
            }
            Row {
                id: id.clone(),
                kind: item.kind,
                source: item.defined_by.label(),
                areas: current.areas_of(id),
                format: item.def.text.clone(),
                run,
            }
        })
        .collect()
}

fn row_json(row: &Row) -> Value {
    let mut value = json!({
        "id": row.id,
        "kind": row.kind.as_str(),
        "source": row.source,
        "areas": row.areas,
    });
    if let Some(format) = &row.format {
        value["format"] = json!(format);
    }
    if let Some(run) = &row.run {
        if let (Value::Object(fields), Ok(Value::Object(mut more))) =
            (&mut value, serde_json::to_value(run))
        {
            // `source` is the layer that defined the item; where the value
            // came from (`exec`, `pushed`) is `from`.
            if let Some(from) = more.remove("source") {
                more.insert("from".to_string(), from);
            }
            fields.extend(more);
        }
    }
    value
}

fn ago(ms: u64) -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64);
    format!("{}s ago", now.saturating_sub(ms) / 1000)
}

fn row_text(row: &Row) -> String {
    let areas = if row.areas.is_empty() {
        "-".to_string()
    } else {
        row.areas.join(", ")
    };
    let mut out = format!(
        "{}  {}  {}  {areas}\n",
        row.id,
        row.kind.as_str(),
        row.source
    );
    let shown = row.run.as_ref().and_then(|run| run.value.as_ref());
    match (shown, &row.format) {
        (Some(value), _) => {
            let from = row
                .run
                .as_ref()
                .and_then(|r| r.source.as_deref())
                .unwrap_or("-");
            out.push_str(&format!("  value: {:?} ({from})\n", value.text));
        }
        (None, Some(format)) => {
            out.push_str(&format!(
                "  format: {format:?}, expanded by tmux in each app\n"
            ));
        }
        (None, None) => out.push_str("  value: none yet\n"),
    }
    if let Some(run) = row.run.as_ref().filter(|run| run.runs > 0) {
        let when = run.last_run.map_or("-".to_string(), ago);
        let took = run.duration_ms.unwrap_or_default();
        out.push_str(&format!(
            "  last run: {when}, took {took} ms; runs {}, failures {}\n",
            run.runs, run.failures
        ));
        if let Some(error) = &run.last_error {
            out.push_str(&format!("  last error: {error}\n"));
        }
    }
    out
}

pub(super) fn explain(layout: &Layout, answer: &Answer) {
    let rows = rows(layout);
    if answer.is_json() {
        println!("{}", Value::Array(rows.iter().map(row_json).collect()));
        return;
    }
    if rows.is_empty() {
        println!("No dynamic items: no `text` or `exec` item is defined.");
        return;
    }
    for row in &rows {
        print!("{}", row_text(row));
    }
}
