//! The canonical state and delta: every field of every type on the wire
//! populated, so nothing is skipped by `skip_serializing_if` and hidden from
//! the decoder.

use crate::control_mode::images::{ImagePlacement, ImageProtocol};
use crate::{
    CellStyle, PaneDelta, TerminalCell, TmuxDelta, TmuxPane, TmuxState, TmuxWindow, WindowDelta,
    WindowType,
};
use std::collections::HashMap;

pub(super) fn cell(c: &str) -> TerminalCell {
    TerminalCell::new(c.to_string())
}

/// A cell with every field set, a row's wrap mark too.
pub(super) fn styled_cell(c: &str) -> TerminalCell {
    let mut cell = TerminalCell::with_style(
        c.to_string(),
        CellStyle {
            fg: Some(crate::CellColor::Rgb {
                r: 200,
                g: 40,
                b: 40,
            }),
            bg: Some(crate::CellColor::Indexed(4)),
            bold: true,
            dim: true,
            italic: true,
            underline: true,
            underline_style: Some(crate::UnderlineStyle::Curly),
            underline_color: Some(crate::CellColor::Indexed(1)),
            strikethrough: true,
            inverse: true,
            url: Some("https://example.com".into()),
            size: None,
        },
    );
    cell.wrapped = Some(true);
    cell
}

pub(super) fn canonical_state() -> TmuxState {
    TmuxState {
        session_name: "tmuxy".to_string(),
        active_window_id: Some("@1".parse().unwrap()),
        active_pane_id: Some("%2".parse().unwrap()),
        panes: vec![
            TmuxPane {
                id: 2,
                tmux_id: "%2".parse().unwrap(),
                window_id: "@1".parse().unwrap(),
                content: std::sync::Arc::new(vec![
                    vec![cell("h"), cell("i")],
                    vec![styled_cell("!")],
                ]),
                cursor_x: 2,
                cursor_y: 0,
                width: 80,
                height: 24,
                x: 0,
                y: 0,
                active: true,
                command: "zsh".to_string(),
                title: "pane title".to_string(),
                border_title: "border".to_string(),
                group_id: Some("g5".parse().unwrap()),
                in_mode: true,
                copy_cursor_x: 3,
                copy_cursor_y: 4,
                alternate_on: true,
                mouse_any_flag: true,
                mouse_all_flag: true,
                mouse_pixels_flag: true,
                marked: true,
                history_size: 1234,
                selection_present: true,
                selection_start_x: 1,
                selection_start_y: -2,
                images: vec![ImagePlacement {
                    id: 7,
                    row: 3,
                    col: 4,
                    width_cells: 10,
                    height_cells: 5,
                    protocol: ImageProtocol::Kitty,
                    stretch: false,
                }],
                cursor_shape: 6,
                cursor_hidden: true,
                pane_state: Some("working".to_string()),
                pane_status: Some(
                    "state=working:progress=40:app=make:msg=QnVpbGRpbmc=".to_string(),
                ),
                pane_ask: Some("eyJ0b2tlbiI6ImExIn0=".to_string()),
                pane_widget: Some("tree".to_string()),
                pane_restore: None,
                pane_mirror: Some(crate::PaneId::parse("%5").expect("a pane id")),
                group_pos: None,
            },
            TmuxPane {
                id: 3,
                content: std::sync::Arc::new(vec![vec![]]),
                width: 80,
                height: 24,
                y: 25,
                command: "nvim".to_string(),
                ..TmuxPane::blank("%3".parse().unwrap(), "@1".parse().unwrap())
            },
        ],
        windows: vec![
            TmuxWindow {
                id: "@1".parse().unwrap(),
                index: 0,
                name: "main".to_string(),
                active: true,
                window_type: Some(WindowType::Tab),
                float_parent: None,
                float_width: None,
                float_height: None,
                float_drawer: None,
                float_bg: None,
                float_noheader: false,
                float_minimized: false,
                sidebar_cols: None,
                sidebar_hidden: false,
                sidebar_panel: None,
                collapsible: true,
                zoomed: true,
                active_pane_id: Some("%2".parse().unwrap()),
                pane_tree: Some(crate::layout::PaneTree::Split {
                    vertical: false,
                    children: vec![
                        crate::layout::PaneTree::Pane("%1".parse().unwrap()),
                        crate::layout::PaneTree::Pane("%2".parse().unwrap()),
                    ],
                }),
                drawing: Some(drawing(2)),
                layout_name: Some("rows.main".to_string()),
                tab_state: crate::tab_state::parse("rows.on=1 rows.size=80%"),
            },
            TmuxWindow {
                id: "@2".parse().unwrap(),
                index: 1,
                name: "float".to_string(),
                active: false,
                window_type: Some(WindowType::Float),
                float_parent: Some("@1".parse().unwrap()),
                float_width: Some(60),
                float_height: Some(20),
                float_drawer: Some("bottom".to_string()),
                float_bg: Some("dim".to_string()),
                float_noheader: true,
                float_minimized: true,
                sidebar_cols: Some(30),
                sidebar_hidden: true,
                sidebar_panel: Some("user.git".to_string()),
                collapsible: false,
                zoomed: false,
                active_pane_id: None,
                pane_tree: None,
                drawing: None,
                layout_name: None,
                tab_state: Default::default(),
            },
        ],
        total_width: 80,
        total_height: 50,
        focus_request: Some("left".to_string()),
        plugins_rev: Some("3f2a9c1b7d4e6a08".to_string()),
        theme_rev: Some("nord:dark".to_string()),
        focus_rev: 3,
        cell_px: Some("9x24".to_string()),
        seq: 41,
    }
}

/// A delta touching every field the client merges, including the removal
/// shapes (`null` pane / window) and the sparse content map.
pub(super) fn canonical_delta() -> TmuxDelta {
    let mut panes: HashMap<crate::PaneId, Option<PaneDelta>> = HashMap::new();
    panes.insert(
        "%2".parse().unwrap(),
        Some(PaneDelta {
            window_id: Some("@2".parse().unwrap()),
            content: Some(HashMap::from([(1usize, vec![cell("x"), styled_cell("y")])])),
            cursor_x: Some(5),
            cursor_y: Some(6),
            width: Some(100),
            height: Some(30),
            x: Some(1),
            y: Some(2),
            active: Some(false),
            command: Some("bash".to_string()),
            title: Some("new title".to_string()),
            border_title: Some("new border".to_string()),
            group_id: Some(None),
            pane_state: Some(Some("idle".to_string())),
            pane_status: Some(None),
            pane_ask: Some(None),
            pane_widget: Some(Some("tree".to_string())),
            pane_restore: None,
            pane_mirror: Some(None),
            group_pos: None,
            in_mode: Some(false),
            copy_cursor_x: Some(7),
            copy_cursor_y: Some(8),
            alternate_on: Some(false),
            mouse_any_flag: Some(false),
            mouse_all_flag: Some(false),
            mouse_pixels_flag: Some(true),
            marked: Some(false),
            history_size: Some(4321),
            selection_present: Some(false),
            selection_start_x: Some(9),
            selection_start_y: Some(-10),
            images: Some(vec![]),
            cursor_shape: Some(2),
            cursor_hidden: Some(false),
        }),
    );
    panes.insert("%3".parse().unwrap(), None);

    let mut windows: HashMap<crate::WindowId, Option<WindowDelta>> = HashMap::new();
    windows.insert(
        "@1".parse().unwrap(),
        Some(WindowDelta {
            index: Some(1),
            name: Some("renamed".to_string()),
            active: Some(false),
            window_type: Some(Some(WindowType::SidebarLeft)),
            float_parent: Some(None),
            float_width: Some(Some(70)),
            float_height: Some(Some(25)),
            float_drawer: Some(Some("top".to_string())),
            float_bg: Some(Some("blur".to_string())),
            float_noheader: Some(true),
            float_minimized: Some(true),
            sidebar_cols: Some(Some(40)),
            sidebar_hidden: Some(true),
            sidebar_panel: Some(Some("core.panel.tree".to_string())),
            collapsible: Some(false),
            zoomed: Some(false),
            active_pane_id: Some(Some("%4".parse().unwrap())),
            pane_tree: Some(Some(crate::layout::PaneTree::Split {
                vertical: true,
                children: vec![
                    crate::layout::PaneTree::Pane("%3".parse().unwrap()),
                    crate::layout::PaneTree::Pane("%4".parse().unwrap()),
                ],
            })),
            drawing: Some(Some(drawing(4))),
            layout_name: Some(Some("rows.main".to_string())),
            tab_state: Some(crate::tab_state::parse("rows.on=1")),
        }),
    );
    windows.insert("@2".parse().unwrap(), None);

    TmuxDelta {
        seq: 42,
        session_name: Some("renamed".to_string()),
        panes: Some(panes),
        windows: Some(windows),
        new_panes: Some(vec![TmuxPane {
            id: 4,
            content: std::sync::Arc::new(vec![vec![cell("n")]]),
            cursor_x: 1,
            width: 40,
            height: 12,
            active: true,
            command: "fish".to_string(),
            history_size: 11,
            ..TmuxPane::blank("%4".parse().unwrap(), "@1".parse().unwrap())
        }]),
        new_windows: Some(vec![TmuxWindow {
            id: "@3".parse().unwrap(),
            index: 2,
            name: "added".to_string(),
            active: false,
            window_type: Some(WindowType::Float),
            float_parent: Some("@2".parse().unwrap()),
            float_width: None,
            float_height: None,
            float_drawer: None,
            float_bg: None,
            float_noheader: false,
            // Another client can have minimized it before this one hears of it.
            float_minimized: true,
            sidebar_cols: None,
            sidebar_hidden: false,
            sidebar_panel: None,
            collapsible: false,
            zoomed: false,
            active_pane_id: None,
            pane_tree: None,
            drawing: None,
            layout_name: None,
            tab_state: Default::default(),
        }]),
        active_window_id: Some(Some("@2".parse().unwrap())),
        active_pane_id: Some(Some("%4".parse().unwrap())),
        focus_request: Some(String::new()),
        plugins_rev: Some("9b1e0d2c4a6f8e31".to_string()),
        theme_rev: Some("gruvbox:light".to_string()),
        focus_rev: Some(4),
        cell_px: Some("8.5x17".to_string()),
        total_width: Some(100),
        total_height: Some(60),
    }
}

/// A window drawn by its layout, everything one can say of `pane`.
fn drawing(pane: u32) -> tmuxy_layout::Drawing {
    use tmuxy_layout::{At, Cells, Drag, Drawing, Edge, Inset, Look, Motion, Slot};
    let cells = Cells {
        x: 0.0,
        y: 0.5,
        width: 40.0,
        height: 1.5,
    };
    Drawing {
        looks: [(
            pane,
            Look {
                at: Some(At { x: 1.0, y: 2.0 }),
                cells: Some(cells),
                inset: Some(Inset {
                    left: 12.0,
                    right: 0.0,
                }),
                opacity: Some(0.8),
                card: true,
            },
        )]
        .into(),
        motion: Some(Motion {
            ms: 150,
            curve: [0.2, 0.0, 0.0, 1.0],
        }),
        drags: vec![Drag {
            panes: vec![pane],
            not: vec![0, 1],
        }],
        slots: vec![Slot {
            place: 2,
            over: cells,
            along: vec![pane],
            edge: Edge::Bottom,
        }],
    }
}
