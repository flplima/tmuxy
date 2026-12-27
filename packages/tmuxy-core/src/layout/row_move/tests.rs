use super::*;
use crate::layout::checksum;

/// A stack in a 30-row window: `%0` folded on top (its header its own first
/// line), a folded row of `%1 | %2` side by side, `%3` folded, `%4` open.
const STACK: &str = "80x30,0,0[80x2,0,0,0,80x1,0,3{40x1,0,3,1,39x1,41,3,2},80x1,0,5,3,80x23,0,7,4]";

/// A move made, and the panes in its order.
fn moved(layout: Option<String>) -> RowMove {
    RowMove::to(layout.expect("a move")).expect("parses")
}

fn body(layout: &str) -> &str {
    layout.split_once(',').map_or(layout, |(_, rest)| rest)
}

#[test]
fn a_row_of_two_moved_up_one_keeps_both_panes_and_their_widths() {
    let moved = moved(move_first_level_row(STACK, 1, 0, Some(4)));
    // The pair is now the top row, so it takes the top row's header line;
    // `%0` gives it up. Both halves keep their widths, the open row its height.
    assert_eq!(
        body(&moved.layout),
        "80x30,0,0[80x2,0,0{40x2,0,0,1,39x2,41,0,2},80x1,0,3,0,80x1,0,5,3,80x23,0,7,4]"
    );
    assert_eq!(moved.order, vec![1, 2, 0, 3, 4]);
    assert_eq!(
        &moved.layout[..4],
        format!("{:04x}", checksum(body(&moved.layout)))
    );
}

#[test]
fn a_card_moved_down_past_the_open_row_keeps_every_height() {
    let moved = moved(move_first_level_row(STACK, 2, 3, Some(4)));
    assert_eq!(
        body(&moved.layout),
        "80x30,0,0[80x2,0,0,0,80x1,0,3{40x1,0,3,1,39x1,41,3,2},80x23,0,5,4,80x1,0,29,3]"
    );
    assert_eq!(moved.order, vec![0, 1, 2, 4, 3]);
}

#[test]
fn no_move_out_of_the_rows_or_onto_itself() {
    assert_eq!(move_first_level_row(STACK, 1, 1, Some(4)), None);
    assert_eq!(move_first_level_row(STACK, 4, 0, Some(4)), None);
    assert_eq!(move_first_level_row("80x30,0,0,1", 0, 1, None), None);
    // Side by side at the root: no rows to move.
    assert_eq!(
        move_first_level_row("80x30,0,0{40x30,0,0,1,39x30,41,0,2}", 0, 1, None),
        None
    );
}

#[test]
fn a_slot_is_the_place_before_a_row() {
    assert_eq!(slot_target(2, 0), Some(0));
    assert_eq!(slot_target(2, 1), Some(1));
    assert_eq!(slot_target(2, 2), None);
    assert_eq!(slot_target(2, 3), None);
    assert_eq!(slot_target(2, 4), Some(3));
}

/// The pane list after the swaps the commands make, as tmux keeps it.
fn swapped(listed: &[u32], commands: &[String]) -> Vec<u32> {
    let mut now = listed.to_vec();
    for c in commands.iter().filter(|c| c.starts_with("swap-pane")) {
        let ids: Vec<u32> = c
            .split_whitespace()
            .filter_map(|w| w.strip_prefix('%')?.parse().ok())
            .collect();
        let (a, b) = (
            now.iter().position(|p| *p == ids[0]).unwrap(),
            now.iter().position(|p| *p == ids[1]).unwrap(),
        );
        now.swap(a, b);
    }
    now
}

#[test]
fn the_panes_are_swapped_into_the_layouts_order_before_it_is_set() {
    let moved = moved(move_first_level_row(STACK, 1, 0, Some(4)));
    // tmux lists a row made by `split-window -f` after the pane it came from.
    let listed = [0, 4, 1, 2, 3];
    let commands = row_move_commands("@1", &moved, &listed, Some(4)).expect("commands");
    assert_eq!(swapped(&listed, &commands), moved.order);
    let n = commands.len();
    assert_eq!(commands[n - 2], "select-pane -t %4");
    assert_eq!(
        commands[n - 1],
        format!("select-layout -t @1 '{}'", moved.layout)
    );
}

#[test]
fn panes_already_in_order_need_only_the_layout() {
    let moved = moved(move_first_level_row(STACK, 1, 0, Some(4)));
    let commands = row_move_commands("@1", &moved, &moved.order, Some(4)).expect("commands");
    assert_eq!(
        commands,
        vec![format!("select-layout -t @1 '{}'", moved.layout)]
    );
}

#[test]
fn no_commands_when_the_listed_panes_are_not_the_layouts() {
    let moved = moved(move_first_level_row(STACK, 1, 0, Some(4)));
    assert_eq!(
        row_move_commands("@1", &moved, &[0, 1, 2, 3], Some(4)),
        None
    );
    assert_eq!(
        row_move_commands("@1", &moved, &[0, 1, 2, 3, 9], Some(4)),
        None
    );
}
