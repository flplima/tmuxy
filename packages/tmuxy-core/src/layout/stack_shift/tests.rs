use super::*;
use crate::layout::{checksum, PaneTree};

/// A stack in a 30-row window: `%0` folded on top (its header its own first
/// line), a folded row of `%1 | %2` side by side, `%3` folded, `%4` open.
const STACK: &str = "80x30,0,0[80x2,0,0,0,80x1,0,3{40x1,0,3,1,39x1,41,3,2},80x1,0,5,3,80x23,0,7,4]";

fn body(layout: &str) -> &str {
    layout.split_once(',').map_or(layout, |(_, rest)| rest)
}

fn rows(layout: &str) -> Vec<PaneTree> {
    match parse(layout).expect("parses").pane_tree() {
        PaneTree::Split {
            vertical: true,
            children,
        } => children,
        other => panic!("not rows: {other:?}"),
    }
}

fn pane(n: u32) -> PaneTree {
    PaneTree::Pane(crate::PaneId::from_number(n))
}

#[test]
fn a_folded_row_leaves_beside_the_open_pane_and_the_stack_folds_again() {
    let shift = leave_stack(STACK, 3, 4, Side::Right, 4, None).expect("a leave");
    let layout = &shift.row_move.layout;
    assert_eq!(
        &layout[..4],
        format!("{:04x}", checksum(body(layout))),
        "{layout}"
    );
    assert_eq!(
        rows(layout),
        vec![
            pane(0),
            PaneTree::Split {
                vertical: false,
                children: vec![pane(1), pane(2)]
            },
            PaneTree::Split {
                vertical: false,
                children: vec![pane(4), pane(3)]
            },
        ]
    );
    // Folded again: the two rows left at their headers, the open row the rest.
    assert_eq!(
        crate::layout::first_level_heights(layout),
        Some(vec![2, 1, 25])
    );
    assert_eq!(shift.row_move.order, vec![0, 1, 2, 4, 3]);
    assert_eq!(shift.active, 4);
    assert_eq!(shift.size, None);
}

#[test]
fn a_leave_sizes_the_window_for_one_folded_row_fewer() {
    // Three folded rows took 2 + 2 + 2 lines; two take 4, two past the band.
    let shift = leave_stack(STACK, 3, 4, Side::Left, 4, Some(24)).expect("a leave");
    assert_eq!(shift.size, Some((80, 26)));
    let layout = &shift.row_move.layout;
    assert!(body(layout).starts_with("80x26,0,0["), "{layout}");
    assert_eq!(
        crate::layout::first_level_heights(layout),
        Some(vec![2, 1, 21])
    );
    assert_eq!(shift.row_move.order, vec![0, 1, 2, 3, 4]);
}

#[test]
fn a_pane_of_the_open_row_joins_the_stack_where_it_left() {
    let left = leave_stack(STACK, 3, 4, Side::Right, 4, None).expect("a leave");
    let back = join_stack(&left.row_move.layout, 3, 2, 4, None).expect("a join");
    assert_eq!(
        rows(&back.row_move.layout),
        vec![
            pane(0),
            PaneTree::Split {
                vertical: false,
                children: vec![pane(1), pane(2)]
            },
            pane(3),
            pane(4),
        ]
    );
    assert_eq!(
        crate::layout::first_level_heights(&back.row_move.layout),
        Some(vec![2, 1, 1, 23])
    );
    assert_eq!(back.row_move.order, vec![0, 1, 2, 3, 4]);
    assert_eq!(back.active, 4);
}

#[test]
fn a_pane_joining_with_the_keyboard_gives_it_to_the_pane_it_leaves() {
    let left = leave_stack(STACK, 3, 4, Side::Right, 4, None).expect("a leave");
    let back = join_stack(&left.row_move.layout, 3, 0, 3, None).expect("a join");
    assert_eq!(back.active, 4);
    assert_eq!(rows(&back.row_move.layout)[0], pane(3));
}

#[test]
fn no_shift_the_stack_cannot_make() {
    // The open row's own pane, a row of two, a target outside the open row.
    assert_eq!(leave_stack(STACK, 4, 4, Side::Right, 4, None), None);
    assert_eq!(leave_stack(STACK, 1, 4, Side::Right, 4, None), None);
    assert_eq!(leave_stack(STACK, 3, 0, Side::Right, 4, None), None);
    // The open row's only pane, a folded pane, a slot past the rows.
    assert_eq!(join_stack(STACK, 4, 0, 4, None), None);
    assert_eq!(join_stack(STACK, 0, 2, 4, None), None);
    let left = leave_stack(STACK, 3, 4, Side::Right, 4, None).expect("a leave");
    assert_eq!(join_stack(&left.row_move.layout, 3, 9, 4, None), None);
}

#[test]
fn sides_are_read_as_the_client_spells_them() {
    assert_eq!(Side::parse("left"), Some(Side::Left));
    assert_eq!(Side::parse("down"), Some(Side::Down));
    assert_eq!(Side::parse("sideways"), None);
}

#[test]
fn the_folded_row_of_a_two_row_stack_leaves_beside_the_open_pane_on_every_side() {
    // `%1` folded on top, `%2` open: no stack is left once `%1` leaves.
    let stack = "80x24,0,0[80x2,0,0,1,80x21,0,3,2]";
    for (side, vertical, children) in [
        (Side::Left, false, vec![pane(1), pane(2)]),
        (Side::Right, false, vec![pane(2), pane(1)]),
        (Side::Up, true, vec![pane(1), pane(2)]),
        (Side::Down, true, vec![pane(2), pane(1)]),
    ] {
        let shift = leave_stack(stack, 1, 2, side, 2, Some(24)).expect("a leave");
        let layout = &shift.row_move.layout;
        assert_eq!(
            &layout[..4],
            format!("{:04x}", checksum(body(layout))),
            "{layout}"
        );
        assert_eq!(
            parse(layout).expect("parses").pane_tree(),
            PaneTree::Split { vertical, children },
            "{side:?}: {layout}"
        );
        assert_eq!(shift.active, 2);
    }
}
