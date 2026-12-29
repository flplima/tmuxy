//! Every field of a pane and a window reaches its delta. A field the full
//! state gains but the delta encoder never compares leaves a client showing
//! the value it first saw until the next full state, as a window's `index`
//! once did. Each field is changed alone, through its wire form, and the
//! delta must carry that field and nothing else.

use std::collections::BTreeSet;
use std::sync::Arc;

use serde::{de::DeserializeOwned, Serialize};
use serde_json::{Map, Value};

use crate::control_mode::images::{ImagePlacement, ImageProtocol};
use crate::ids::test_ids::{pid, wid};
use crate::layout::PaneTree;
use crate::serde_fields::names;
use crate::{
    PaneDelta, TerminalCell, TmuxDelta, TmuxPane, TmuxState, TmuxWindow, WindowDelta, WindowType,
};

/// A pane's fields a delta does not carry: the ids its entry is keyed by.
const PANE_KEYS: [&str; 2] = ["id", "tmux_id"];
/// A window's; see `PANE_KEYS`.
const WINDOW_KEYS: [&str; 1] = ["id"];

/// A pane with every optional field set and every flag off its default, so
/// leaving a field out is a change.
fn full_pane() -> TmuxPane {
    TmuxPane {
        id: 2,
        tmux_id: pid("%2"),
        window_id: wid("@1"),
        content: Arc::new(vec![vec![TerminalCell::new("h".to_string())]]),
        cursor_x: 1,
        cursor_y: 2,
        width: 80,
        height: 24,
        x: 3,
        y: 4,
        active: true,
        command: "zsh".to_string(),
        title: "title".to_string(),
        border_title: "border".to_string(),
        group_id: Some("g5".parse().unwrap_or_else(|e| panic!("{e:?}"))),
        group_pos: Some(1),
        in_mode: true,
        copy_cursor_x: 5,
        copy_cursor_y: 6,
        alternate_on: true,
        mouse_any_flag: true,
        mouse_all_flag: true,
        mouse_pixels_flag: true,
        marked: true,
        history_size: 100,
        selection_present: true,
        selection_start_x: 7,
        selection_start_y: -8,
        images: vec![ImagePlacement {
            id: 1,
            row: 0,
            col: 0,
            width_cells: 2,
            height_cells: 2,
            protocol: ImageProtocol::Kitty,
            stretch: true,
        }],
        cursor_shape: 2,
        cursor_hidden: true,
        pane_state: Some("working".to_string()),
        pane_status: Some("state=working".to_string()),
        pane_ask: Some("ask".to_string()),
        pane_widget: Some("tree".to_string()),
        pane_restore: Some("vim".to_string()),
        pane_mirror: Some(crate::PaneId::parse("%5").expect("a pane id")),
    }
}

/// A window with every optional field set and every flag on; see `full_pane`.
fn full_window() -> TmuxWindow {
    TmuxWindow {
        id: wid("@1"),
        index: 3,
        name: "main".to_string(),
        active: true,
        window_type: Some(WindowType::Float),
        float_parent: Some(wid("@0")),
        float_width: Some(60),
        float_height: Some(20),
        float_drawer: Some("bottom".to_string()),
        float_bg: Some("#000".to_string()),
        float_noheader: true,
        float_minimized: true,
        sidebar_cols: Some(30),
        sidebar_hidden: true,
        sidebar_panel: Some("core.panel.tree".to_string()),
        collapsible: true,
        zoomed: true,
        active_pane_id: Some(pid("%2")),
        pane_tree: Some(PaneTree::Pane(pid("%2"))),
        drawing: Some(tmuxy_layout::Drawing::default()),
        layout_name: Some("rows.main".to_string()),
        tab_state: crate::tab_state::parse("rows.on=1"),
    }
}

/// `T`'s wire field names but `except`.
fn field_set<T: DeserializeOwned>(except: &[&str]) -> BTreeSet<&'static str> {
    names::<T>()
        .unwrap_or_else(|| panic!("no plain struct"))
        .iter()
        .copied()
        .filter(|field| !except.contains(field))
        .collect()
}

fn wire<T: Serialize>(value: &T) -> Map<String, Value> {
    match serde_json::to_value(value) {
        Ok(Value::Object(fields)) => fields,
        other => panic!("not an object on the wire: {other:?}"),
    }
}

/// `value` with `field` changed: left out when that still decodes, or else
/// flipped, bumped or extended.
fn with_changed<T: Serialize + DeserializeOwned>(value: &T, field: &str) -> T {
    let mut fields = wire(value);
    let original = fields.get(field).cloned();
    fields.remove(field);
    if let Ok(changed) = serde_json::from_value::<T>(Value::Object(fields.clone())) {
        if wire(&changed).get(field) != original.as_ref() {
            return changed;
        }
    }
    let changed = match original {
        Some(Value::Bool(b)) => Value::Bool(!b),
        Some(Value::Number(n)) => Value::from(n.as_i64().unwrap_or_default() + 1),
        Some(Value::String(s)) => Value::String(s + "1"),
        Some(Value::Array(mut items)) if !items.is_empty() => {
            items.push(items[0].clone());
            Value::Array(items)
        }
        other => panic!("`{field}` ({other:?}): give the fixture a value this can change"),
    };
    fields.insert(field.to_string(), changed);
    serde_json::from_value(Value::Object(fields))
        .unwrap_or_else(|e| panic!("`{field}` changed does not decode: {e}"))
}

/// What a delta of `full` against itself with only `field` changed carries,
/// for every field but the keys.
fn delta_keys_by_field<T, D>(
    full: &T,
    keys: &[&str],
    delta: impl Fn(&T, &T) -> D,
) -> Vec<(&'static str, Vec<String>)>
where
    T: Serialize + DeserializeOwned,
    D: Serialize,
{
    let fields = names::<T>().unwrap_or_else(|| panic!("no plain struct"));
    fields
        .iter()
        .filter(|field| !keys.contains(field))
        .map(|field| {
            let changed = with_changed(full, field);
            (
                *field,
                wire(&delta(full, &changed)).keys().cloned().collect(),
            )
        })
        .collect()
}

fn assert_every_field_reaches_its_delta<T, D>(full: &T, keys: &[&str], delta: impl Fn(&T, &T) -> D)
where
    T: Serialize + DeserializeOwned,
    D: Serialize + DeserializeOwned,
{
    assert_eq!(
        field_set::<T>(keys),
        field_set::<D>(&[]),
        "the state's fields and its delta's differ"
    );
    assert!(
        wire(&delta(full, full)).is_empty(),
        "an unchanged value has an empty delta"
    );
    for (field, carried) in delta_keys_by_field(full, keys, delta) {
        assert_eq!(
            carried,
            vec![field.to_string()],
            "changing `{field}` alone should send `{field}` alone"
        );
    }
}

#[test]
fn every_pane_field_reaches_the_pane_delta() {
    assert_every_field_reaches_its_delta::<_, PaneDelta>(
        &full_pane(),
        &PANE_KEYS,
        super::delta_emit::pane_delta,
    );
}

#[test]
fn every_window_field_reaches_the_window_delta() {
    assert_every_field_reaches_its_delta::<_, WindowDelta>(
        &full_window(),
        &WINDOW_KEYS,
        super::delta_emit::window_delta,
    );
}

/// The session's fields a delta leaves to the next full state: the panes and
/// windows it carries by id instead. A field added here is a decision; this
/// list only shrinks.
const STATE_ONLY: [&str; 2] = ["panes", "windows"];
/// What a delta carries that a state has no field for: the panes and windows
/// by id, and the ones that appeared.
const DELTA_ONLY: [&str; 4] = ["panes", "windows", "new_panes", "new_windows"];

#[test]
fn every_session_field_has_its_delta_field() {
    assert_eq!(
        field_set::<TmuxState>(&STATE_ONLY),
        field_set::<TmuxDelta>(&DELTA_ONLY),
        "the session's fields and its delta's differ"
    );
}

/// A session with every optional field set; see `full_pane`.
fn full_state() -> TmuxState {
    TmuxState {
        session_name: "work".to_string(),
        active_window_id: Some(wid("@1")),
        active_pane_id: Some(pid("%2")),
        panes: Vec::new(),
        windows: Vec::new(),
        total_width: 80,
        total_height: 24,
        focus_request: Some("left".to_string()),
        plugins_rev: Some("rev".to_string()),
        theme_rev: Some("nord:dark".to_string()),
        focus_rev: 3,
        cell_px: Some("9x24".to_string()),
        seq: 1,
    }
}

/// The session's own fields reach the delta: `tmuxy session rename` once
/// changed the name in the state and sent nothing, so the status line kept
/// the old one. The panes and windows ride by id (above); `seq` numbers
/// every delta.
#[test]
fn every_session_field_reaches_the_delta() {
    let full = full_state();
    let carried = |state: &TmuxState| -> Vec<String> {
        let mut keys = wire(&super::delta_emit::session_delta(&full, state));
        keys.remove("seq");
        keys.keys().cloned().collect()
    };
    assert!(
        carried(&full).is_empty(),
        "an unchanged session has an empty delta"
    );
    for field in field_set::<TmuxState>(&["panes", "windows", "seq"]) {
        assert_eq!(
            carried(&with_changed(&full, field)),
            vec![field.to_string()],
            "changing `{field}` alone should send `{field}` alone"
        );
    }
}
