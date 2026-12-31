//! A stacked tab's window is taller than the client by the lines its folded
//! rows take past the two rows the UI draws them in, so the open row keeps
//! the client's rows minus two (`layout::fold_extra_rows`); zoomed or
//! unstacked, it is the client's size again.

use super::tests::{core, marked, response, sent, Core};
use super::*;
use crate::constants::tmux_formats::{PaneColumn, RowBuilder, TmuxList, WindowColumn};
use crate::control_mode::state::{
    LIST_BEGIN_MARKER, LIST_END_MARKER, REPLY_BEGIN_MARKER, REPLY_END_MARKER,
};

const ROWS: u32 = 6;

/// Six full-width rows in a window `rows` tall, the last open, as tmux
/// reports them under `pane-border-status top`: the top row's first line is
/// its header, each other row's header is the line above it.
fn rows_at(rows: u32) -> Vec<(u32, u32, u32)> {
    let mut out = Vec::new();
    let mut y = 0;
    for k in 0..ROWS {
        let h = match k {
            0 => 2,
            k if k == ROWS - 1 => rows - y,
            _ => 1,
        };
        out.push((k, y, h));
        y += h + 1;
    }
    out
}

fn layout_text(rows: u32) -> String {
    let cells: Vec<String> = rows_at(rows)
        .into_iter()
        .map(|(k, y, h)| format!("80x{h},0,{y},{k}"))
        .collect();
    let body = format!("80x{rows},0,0[{}]", cells.join(","));
    format!("{:04x},{body}", crate::layout::checksum(&body))
}

fn layout_at(rows: u32) -> ControlModeEvent {
    layout_change(layout_text(rows))
}

fn list(core: &Core, list: TmuxList, rows: String) -> [ControlModeEvent; 3] {
    [
        marked(core, LIST_BEGIN_MARKER, list.name()),
        response(&rows),
        marked(core, LIST_END_MARKER, ""),
    ]
}

/// tmux's answer to `list-panes` for the window `rows` tall.
fn panes_at(core: &Core, rows: u32) -> [ControlModeEvent; 3] {
    let lines = rows_at(rows)
        .into_iter()
        .map(|(k, y, h)| {
            let (y, h) = if y == 0 { (1, h - 1) } else { (y, h) };
            RowBuilder::<PaneColumn>::new()
                .set(PaneColumn::PaneId, format!("%{k}"))
                .set(PaneColumn::PaneIndex, k)
                .set(PaneColumn::Left, 0)
                .set(PaneColumn::Top, y)
                .set(PaneColumn::Width, 80)
                .set(PaneColumn::Height, h)
                .set(PaneColumn::Active, u8::from(k == ROWS - 1))
                .set(PaneColumn::Command, "bash")
                .set(PaneColumn::Mode, 0)
                .set(PaneColumn::WindowId, "@0")
                .build()
        })
        .collect::<Vec<_>>()
        .join("\n");
    list(core, TmuxList::Panes, lines)
}

fn windows(core: &Core, collapsible: bool, zoomed: bool) -> [ControlModeEvent; 3] {
    list(
        core,
        TmuxList::Windows,
        window_row(collapsible, zoomed).build(),
    )
}

fn window_row(collapsible: bool, zoomed: bool) -> RowBuilder<WindowColumn> {
    RowBuilder::<WindowColumn>::new()
        .set(WindowColumn::WindowId, "@0")
        .set(WindowColumn::Index, 0)
        .set(WindowColumn::Active, 1)
        .set(WindowColumn::WindowType, "tab")
        .set(WindowColumn::Zoomed, u8::from(zoomed))
        .set(
            WindowColumn::Collapsible,
            if collapsible { "1" } else { "" },
        )
        .set(WindowColumn::Name, "stack")
}

fn steps(
    core: &mut Core,
    events: impl IntoIterator<Item = ControlModeEvent>,
    now: Instant,
) -> Vec<String> {
    let mut lines = Vec::new();
    for event in events {
        lines.extend(sent(&core.step(event, now)).into_iter().map(String::from));
    }
    lines
}

/// What the core sends for the events `make` builds from what it knows now.
fn feed(
    core: &mut Core,
    make: impl FnOnce(&Core) -> Vec<ControlModeEvent>,
    now: Instant,
) -> Vec<String> {
    let events = make(core);
    steps(core, events, now)
}

/// The heights of the first-level rows a `select-layout` line asks for.
fn heights(line: &str) -> Option<Vec<u32>> {
    let layout = line.split('\'').nth(1)?;
    crate::layout::first_level_heights(layout)
}

#[test]
fn a_stacked_tab_is_made_taller_and_given_back_its_size_when_zoomed_or_unstacked() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 40), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(40)], now);

    // Five rows folded in a 40-row client: the window is 48, and the rows
    // are folded again at that size in the same batch, right behind it.
    let lines: Vec<String> = sent(&core.set_client_size(80, 40))
        .into_iter()
        .map(String::from)
        .collect();
    assert_eq!(lines.len(), 2, "{lines:?}");
    assert_eq!(lines[0], "resizew -t @0 -x 80 -y 48");
    assert!(lines[1].starts_with("select-layout -t @0 '"), "{lines:?}");
    assert_eq!(heights(&lines[1]), Some(vec![2, 1, 1, 1, 1, 37]));

    // tmux takes it: the open row has 37 lines, and nothing more is asked.
    let events = [vec![layout_at(48)], panes_at(&core, 48).to_vec()].concat();
    steps(&mut core, events, now);
    assert!(sent(&core.set_client_size(80, 40)).is_empty());

    // Zoomed, the window is the client's size: the zoomed pane fills the screen.
    let lines = feed(&mut core, |c| windows(c, true, true).to_vec(), now);
    assert_eq!(lines, ["resizew -t @0 -x 80 -y 40"]);
    feed(&mut core, |c| panes_at(c, 40).to_vec(), now);

    // Unzoomed, taller again, folded at the new size in the same batch.
    let lines = feed(&mut core, |c| windows(c, true, false).to_vec(), now);
    let resize = lines.iter().position(|l| l == "resizew -t @0 -x 80 -y 48");
    let resize = resize.unwrap_or_else(|| panic!("no resize to 48 in {lines:?}"));
    assert_eq!(heights(&lines[resize + 1]), Some(vec![2, 1, 1, 1, 1, 37]));
    feed(&mut core, |c| panes_at(c, 48).to_vec(), now);

    // Unstacked: the client's 40 rows again, and no fold layout with it.
    let lines = feed(&mut core, |c| windows(c, false, false).to_vec(), now);
    assert!(
        lines.iter().any(|l| l == "resizew -t @0 -x 80 -y 40"),
        "{lines:?}"
    );
    assert!(
        lines
            .iter()
            .all(|l| heights(l) != Some(vec![2, 1, 1, 1, 1, 37])),
        "{lines:?}"
    );
}

/// A connection made to a stack already in its shape hears no
/// `%layout-change`: the window list alone tells the client which panes stack,
/// and a folded pane picked then opens.
#[test]
fn a_stack_met_on_connecting_is_known_from_the_window_list_and_opens_the_pane_picked() {
    let (mut core, now) = core("app");
    let row = window_row(true, false).set(WindowColumn::Layout, layout_text(48));
    let events = [
        panes_at(&core, 48),
        list(&core, TmuxList::Windows, row.build()),
    ]
    .concat();
    steps(&mut core, events, now);
    let state = core.aggregator.to_tmux_state();
    assert_eq!(
        state.windows[0].pane_tree,
        crate::layout::parse(&layout_text(48))
            .as_ref()
            .map(crate::layout::PaneTree::from)
    );

    let picked = ControlModeEvent::WindowPaneChanged {
        window_id: WindowId::from_number(0),
        pane_id: crate::PaneId::from_number(2),
    };
    let lines = steps(&mut core, [picked], now);
    let fold = lines.iter().find_map(|line| heights(line));
    assert_eq!(fold, Some(vec![2, 1, 37, 1, 1, 1]), "{lines:?}");
}

/// A client moves a folded row (`tmuxy-layout-drop <pane> <place>`): the
/// monitor sends one line that swaps the panes into the new order, gives the
/// keyboard back and sets the reordered layout, every row its height kept.
#[test]
fn a_stack_move_is_one_line_of_swaps_and_the_reordered_layout() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 48), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(48)], now);

    // `%2` (the third row) put before the first.
    let out = core.command("tmuxy-layout-drop %2 0", None, now);
    let line = out
        .lines
        .iter()
        .find(|l| l.contains("select-layout"))
        .unwrap_or_else(|| panic!("no layout in {:?}", out.lines));
    let commands: Vec<&str> = line.split(" ; ").collect();
    assert!(
        commands
            .iter()
            .any(|c| c.starts_with("swap-pane -d -s %2 -t %0")),
        "{commands:?}"
    );
    assert!(commands.contains(&"select-pane -t %5"), "{commands:?}");
    let layout = commands
        .iter()
        .find_map(|c| c.strip_prefix("select-layout -t @0 '"))
        .and_then(|l| l.split('\'').next())
        .expect("the layout");
    assert_eq!(
        crate::layout::first_level_heights(layout),
        Some(vec![2, 1, 1, 1, 1, 37])
    );
    let tree = crate::layout::PaneTree::from(&crate::layout::parse(layout).expect("parses"));
    let crate::layout::PaneTree::Split { children, .. } = tree else {
        panic!("not rows: {tree:?}")
    };
    let first: Vec<_> = children
        .iter()
        .map(|c| match c {
            crate::layout::PaneTree::Pane(id) => id.number(),
            _ => panic!("a row of panes"),
        })
        .collect();
    assert_eq!(first, vec![2, 0, 1, 3, 4, 5]);

    // Put back where it is: tmux is asked nothing but the verb, which it refuses.
    let out = core.command("tmuxy-layout-drop %2 0", None, now);
    assert!(out.lines.iter().all(|l| !l.contains("select-layout")));
}

/// The layout a verb's line sets.
fn layout_set(out: &Outgoing) -> String {
    out.lines
        .iter()
        .flat_map(|l| l.split(" ; "))
        .find_map(|c| c.strip_prefix("select-layout -t @0 '"))
        .and_then(|l| l.split('\'').next())
        .map(str::to_string)
        .unwrap_or_else(|| panic!("no layout in {:?}", out.lines))
}

fn layout_change(layout: String) -> ControlModeEvent {
    ControlModeEvent::LayoutChange {
        window_id: WindowId::from_number(0),
        layout: layout.clone(),
        visible_layout: layout,
        flags: "*".to_string(),
    }
}

/// A row moved, and moved back: the first move's swaps put tmux's list in a
/// new order, which no notification reports (a `%layout-change` names cells,
/// not list places), so the second swaps from the order the first made, and
/// the panes land in their own cells.
#[test]
fn a_second_move_swaps_from_the_order_the_first_made() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 48), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(48)], now);
    let swaps = |out: &Outgoing| -> Vec<String> {
        out.lines
            .iter()
            .flat_map(|l| l.split(" ; "))
            .filter(|c| c.starts_with("swap-pane"))
            .map(str::to_string)
            .collect()
    };

    let out = core.command("tmuxy-layout-drop %2 1", None, now);
    assert_eq!(swaps(&out), vec!["swap-pane -d -s %2 -t %1"]);
    steps(&mut core, [layout_change(layout_set(&out))], now);

    let out = core.command("tmuxy-layout-drop %2 3", None, now);
    assert_eq!(swaps(&out), vec!["swap-pane -d -s %1 -t %2"]);
}

/// The six rows' layout with the cells of `%4` and `%5` swapped, at the
/// heights given: what tmux 3.8 reports between the commands of a move.
fn swapped(heights: [u32; ROWS as usize]) -> ControlModeEvent {
    let rows: u32 = heights.iter().sum::<u32>() + ROWS - 1;
    let mut y = 0;
    let cells: Vec<String> = heights
        .iter()
        .zip([0, 1, 2, 3, 5, 4])
        .map(|(h, pane)| {
            let cell = format!("80x{h},0,{y},{pane}");
            y += h + 1;
            cell
        })
        .collect();
    let body = format!("80x{rows},0,0[{}]", cells.join(","));
    layout_change(format!("{:04x},{body}", crate::layout::checksum(&body)))
}

/// tmux 3.8 reports the window after each command of the move's line, not
/// once the line is done (3.7 and earlier): the panes swapped in the old
/// rows, then the move's own layout. The first is not folded again or sized:
/// a fold or a `resizew` sent then lands after the move's layout and puts
/// the old rows back. Once the reply is in, the window is the core's to keep
/// in shape again.
#[test]
fn a_move_reported_command_by_command_is_not_folded_back_into_its_old_rows() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 40), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(40)], now);
    sent(&core.set_client_size(80, 40));
    let events = [vec![layout_at(48)], panes_at(&core, 48).to_vec()].concat();
    steps(&mut core, events, now);

    // The card over the open row, put under it.
    let out = core.command("tmuxy-layout-drop %4 6", None, now);
    let id = out
        .reply_id
        .expect("the move waits on its reply")
        .to_string();
    let layout = layout_set(&out);

    let pane_changed = |pane: u32| ControlModeEvent::WindowPaneChanged {
        window_id: WindowId::from_number(0),
        pane_id: crate::PaneId::from_number(pane),
    };
    let events = [
        marked(&core, REPLY_BEGIN_MARKER, &id),
        pane_changed(4),
        pane_changed(5),
        swapped([2, 1, 1, 1, 1, 37]),
    ];
    let between = steps(&mut core, events, now);
    assert!(
        between
            .iter()
            .flat_map(|l| l.split(" ; "))
            .all(|c| !c.starts_with("select-layout") && !c.starts_with("resizew")),
        "the old rows folded or sized while the move runs: {between:?}"
    );

    let events = [layout_change(layout), marked(&core, REPLY_END_MARKER, &id)];
    let after = steps(&mut core, events, now);
    assert!(
        after
            .iter()
            .flat_map(|l| l.split(" ; "))
            .filter(|c| c.starts_with("select-layout"))
            .all(|c| heights(c) == Some(vec![2, 1, 1, 1, 37, 1])),
        "folded back into the old rows: {after:?}"
    );

    // The move is done: a window tmux leaves out of shape is folded again.
    let refold = steps(&mut core, [swapped([2, 1, 1, 1, 1, 37])], now);
    assert!(
        refold.iter().any(|l| l.contains("select-layout")),
        "{refold:?}"
    );
}

/// A stack as a plugin's layout draws it: only one in shape, the rows that
/// are not open as cards.
#[derive(Debug)]
struct DrawnStack;

impl crate::layout::Arrangement for DrawnStack {
    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<String> {
        crate::layout::Stack.arrange(layout, active, size)
    }

    fn undo(&self, layout: &str) -> Option<String> {
        crate::layout::Stack.undo(layout)
    }

    fn draw(&self, layout: &str, active: u32) -> Option<tmuxy_layout::Drawing> {
        if self.arrange(layout, active, None).is_some() {
            return None;
        }
        let card = |pane: u32| tmuxy_layout::Look {
            card: pane != active,
            ..Default::default()
        };
        let panes = crate::layout::parse(layout)?.panes();
        Some(tmuxy_layout::Drawing {
            looks: panes.into_iter().map(|p| (p, card(p))).collect(),
            ..Default::default()
        })
    }
}

/// A split opens a second row until tmux has carried out the `select-layout`
/// that folds it. The clients are told of that moment, so it is drawn as the
/// fold will leave it: drawn as it is, every card opened for a frame or more.
#[test]
fn a_stack_a_split_put_out_of_shape_is_drawn_folded() {
    let (mut core, now) = core("app");
    let mut layouts = crate::layout::Layouts::default();
    layouts.insert("test.rows".to_string(), std::sync::Arc::new(DrawnStack));
    core.aggregator.set_layouts(layouts);
    let window = window_row(false, false)
        .set(WindowColumn::LayoutTag, "test.rows")
        .build();
    let events = [panes_at(&core, 40), list(&core, TmuxList::Windows, window)].concat();
    steps(&mut core, events, now);
    let cards = |core: &mut Core| -> Option<Vec<u32>> {
        let drawing = core.aggregator.to_tmux_state().windows.remove(0).drawing?;
        let folded = drawing.looks.into_iter().filter(|(_, look)| look.card);
        Some(folded.map(|(pane, _)| pane).collect())
    };
    steps(&mut core, [layout_at(40)], now);
    assert_eq!(cards(&mut core), Some(vec![0, 1, 2, 3, 4]));

    let split = "80x40,0,0[80x2,0,0,0,80x1,0,3,1,80x1,0,5,2,80x1,0,7,3,80x15,0,9,4,80x15,0,25,5]";
    let split = format!("{:04x},{split}", crate::layout::checksum(split));
    let lines = steps(&mut core, [layout_change(split)], now);
    assert!(
        lines.iter().any(|l| l.starts_with("select-layout -t @0 '")),
        "the fold is on its way: {lines:?}"
    );
    assert_eq!(cards(&mut core), Some(vec![0, 1, 2, 3, 4]));
}

/// The option still names the layout, which nothing answers for any more: left
/// alone, the folded rows would stay one line high with no card to open them.
#[test]
fn a_stack_whose_plugin_is_removed_has_its_rows_made_even() {
    let (mut core, now) = core("app");
    let mut layouts = crate::layout::Layouts::default();
    layouts.insert("test.rows".to_string(), std::sync::Arc::new(DrawnStack));
    sent(&core.set_layouts(layouts.clone(), now));
    let window = window_row(false, false)
        .set(WindowColumn::LayoutTag, "test.rows")
        .build();
    let events = [panes_at(&core, 40), list(&core, TmuxList::Windows, window)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(40)], now);

    let undone = |actions: &[Action<&'static str>]| -> Vec<Vec<u32>> {
        sent(actions).into_iter().filter_map(heights).collect()
    };
    let read_again = core.set_layouts(layouts, now);
    assert!(
        undone(&read_again).is_empty(),
        "still there: {read_again:?}"
    );
    assert!(
        matches!(read_again.last(), Some(Action::Emit(_))),
        "the clients are told how it is drawn now: {read_again:?}"
    );
    let removed = core.set_layouts(crate::layout::Layouts::default(), now);
    assert_eq!(undone(&removed), [vec![6, 6, 6, 6, 6, 5]]);
    let again = core.set_layouts(crate::layout::Layouts::default(), now);
    assert!(undone(&again).is_empty(), "undone once: {again:?}");
}
