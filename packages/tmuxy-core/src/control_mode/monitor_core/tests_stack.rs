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
    let layout = layout_text(rows);
    ControlModeEvent::LayoutChange {
        window_id: WindowId::from_number(0),
        layout: layout.clone(),
        visible_layout: layout,
        flags: "*".to_string(),
    }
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
        crate::layout::parse(&layout_text(48)).map(|root| root.pane_tree())
    );

    let picked = ControlModeEvent::WindowPaneChanged {
        window_id: WindowId::from_number(0),
        pane_id: crate::PaneId::from_number(2),
    };
    let lines = steps(&mut core, [picked], now);
    let fold = lines.iter().find_map(|line| heights(line));
    assert_eq!(fold, Some(vec![2, 1, 37, 1, 1, 1]), "{lines:?}");
}

/// A client moves a folded row (`tmuxy-stack-move <pane> <slot>`): the
/// monitor sends one line that swaps the panes into the new order, gives the
/// keyboard back and sets the reordered layout, every row its height kept.
#[test]
fn a_stack_move_is_one_line_of_swaps_and_the_reordered_layout() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 48), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(48)], now);

    // `%2` (the third row) put before the first.
    let out = core.command("tmuxy-stack-move %2 0", None, now);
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
    let tree = crate::layout::parse(layout).expect("parses").pane_tree();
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
    let out = core.command("tmuxy-stack-move %2 0", None, now);
    assert!(out.lines.iter().all(|l| !l.contains("select-layout")));
}

/// A client takes a folded row out beside the open pane
/// (`tmuxy-stack-leave <pane> <target> <side>`): one line that resizes the
/// window for one folded row fewer, then sets the layout with the row beside
/// the open pane, the stack folded at the new height.
#[test]
fn a_stack_leave_is_one_line_that_resizes_then_sets_the_layout() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 40), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(40)], now);
    sent(&core.set_client_size(80, 40));
    let events = [vec![layout_at(48)], panes_at(&core, 48).to_vec()].concat();
    steps(&mut core, events, now);

    let out = core.command("tmuxy-stack-leave %4 %5 right", None, now);
    let line = out
        .lines
        .iter()
        .find(|l| l.contains("select-layout"))
        .unwrap_or_else(|| panic!("no layout in {:?}", out.lines));
    let commands: Vec<&str> = line.split(" ; ").collect();
    let resize = commands
        .iter()
        .position(|c| *c == "resizew -t @0 -x 80 -y 46");
    let layout = commands.iter().position(|c| c.starts_with("select-layout"));
    assert!(
        resize.is_some() && resize < layout,
        "the resize goes first: {commands:?}"
    );
    // Four rows folded, the open row's 37 lines kept.
    assert_eq!(
        heights(commands[layout.unwrap()]),
        Some(vec![2, 1, 1, 1, 37])
    );

    // The list read behind the swaps answers before tmux reports the new
    // layout, with the window already its new height: any fold sent then is
    // of the rows the leave made, not the ones it took apart.
    let again = feed(&mut core, |core| panes_at(core, 46).to_vec(), now);
    let refolds: Vec<&str> = again
        .iter()
        .flat_map(|l| l.split(" ; "))
        .filter(|c| c.starts_with("select-layout"))
        .collect();
    assert!(
        refolds
            .iter()
            .all(|c| heights(c) == Some(vec![2, 1, 1, 1, 37])),
        "folded back into the old rows: {refolds:?}"
    );

    // A folded row is in the stack already: tmux gets the verb.
    let out = core.command("tmuxy-stack-join %0 0", None, now);
    assert!(out.lines.iter().all(|l| !l.contains("select-layout")));
}

/// A row taken out beside the open pane and folded back in: the leave's
/// swaps put tmux's list in a new order, which no notification reports (a
/// `%layout-change` names cells, not list places), so the join swaps from
/// the order the leave made, and the panes land in their own cells.
#[test]
fn a_join_after_a_leave_swaps_from_the_order_the_leave_made() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 48), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(48)], now);

    let set_layout = |out: &Outgoing| -> String {
        out.lines
            .iter()
            .flat_map(|l| l.split(" ; "))
            .find_map(|c| c.strip_prefix("select-layout -t @0 '"))
            .and_then(|l| l.split('\'').next())
            .map(str::to_string)
            .unwrap_or_else(|| panic!("no layout in {:?}", out.lines))
    };
    let swaps = |out: &Outgoing| -> Vec<String> {
        out.lines
            .iter()
            .flat_map(|l| l.split(" ; "))
            .filter(|c| c.starts_with("swap-pane"))
            .map(str::to_string)
            .collect()
    };

    let out = core.command("tmuxy-stack-leave %4 %5 right", None, now);
    assert_eq!(swaps(&out), vec!["swap-pane -d -s %5 -t %4"]);
    let layout = set_layout(&out);
    steps(
        &mut core,
        [ControlModeEvent::LayoutChange {
            window_id: WindowId::from_number(0),
            layout: layout.clone(),
            visible_layout: layout,
            flags: "*".to_string(),
        }],
        now,
    );

    let out = core.command("tmuxy-stack-join %4 4", None, now);
    assert_eq!(swaps(&out), vec!["swap-pane -d -s %4 -t %5"]);
    // The keyboard is put on the open pane even where it already is: the
    // press that started the drag selected %4, and tmux may not have said so.
    assert!(
        out.lines.iter().any(|l| l.contains("select-pane -t %5")),
        "{:?}",
        out.lines
    );
}

/// The six rows' layout with the cells of `%4` and `%5` swapped, at the
/// heights given: what tmux 3.8 reports between the commands of a leave.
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
    let layout = format!("{:04x},{body}", crate::layout::checksum(&body));
    ControlModeEvent::LayoutChange {
        window_id: WindowId::from_number(0),
        layout: layout.clone(),
        visible_layout: layout,
        flags: "*".to_string(),
    }
}

/// tmux 3.8 reports the window after each command of the leave's line, not
/// once the line is done (3.7 and earlier): the panes swapped in the old
/// rows, then the old rows at the new height, then the leave's own layout.
/// Neither of the first two is folded again or sized: a fold or a `resizew`
/// sent then lands after the leave's layout and puts the old rows back, the
/// row that left a folded row of its own again. Once the reply is in, the
/// window is the core's to keep in shape again.
#[test]
fn a_leave_reported_command_by_command_is_not_folded_back_into_its_old_rows() {
    let (mut core, now) = core("app");
    let events = [panes_at(&core, 40), windows(&core, true, false)].concat();
    steps(&mut core, events, now);
    steps(&mut core, [layout_at(40)], now);
    sent(&core.set_client_size(80, 40));
    let events = [vec![layout_at(48)], panes_at(&core, 48).to_vec()].concat();
    steps(&mut core, events, now);

    let out = core.command("tmuxy-stack-leave %4 %5 right", None, now);
    let id = out
        .reply_id
        .expect("the leave waits on its reply")
        .to_string();
    let layout = out
        .lines
        .iter()
        .flat_map(|l| l.split(" ; "))
        .find_map(|c| c.strip_prefix("select-layout -t @0 '"))
        .and_then(|l| l.split('\'').next())
        .map(str::to_string)
        .unwrap_or_else(|| panic!("no layout in {:?}", out.lines));

    let pane_changed = |pane: u32| ControlModeEvent::WindowPaneChanged {
        window_id: WindowId::from_number(0),
        pane_id: crate::PaneId::from_number(pane),
    };
    let events = [
        marked(&core, REPLY_BEGIN_MARKER, &id),
        pane_changed(4),
        pane_changed(5),
        swapped([2, 1, 1, 1, 1, 37]),
        swapped([1, 1, 1, 1, 1, 36]),
    ];
    let between = steps(&mut core, events, now);
    assert!(
        between
            .iter()
            .flat_map(|l| l.split(" ; "))
            .all(|c| !c.starts_with("select-layout") && !c.starts_with("resizew")),
        "the old rows folded or sized while the leave runs: {between:?}"
    );

    let events = [
        ControlModeEvent::LayoutChange {
            window_id: WindowId::from_number(0),
            layout: layout.clone(),
            visible_layout: layout,
            flags: "*".to_string(),
        },
        marked(&core, REPLY_END_MARKER, &id),
    ];
    let after = steps(&mut core, events, now);
    assert!(
        after
            .iter()
            .flat_map(|l| l.split(" ; "))
            .filter(|c| c.starts_with("select-layout"))
            .all(|c| heights(c) == Some(vec![2, 1, 1, 1, 37])),
        "folded back into the old rows: {after:?}"
    );

    // The leave is done: a window tmux leaves out of shape is folded again.
    let refold = steps(&mut core, [swapped([1, 1, 1, 1, 1, 36])], now);
    assert!(
        refold.iter().any(|l| l.contains("select-layout")),
        "{refold:?}"
    );
}
