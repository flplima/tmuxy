use super::*;
use proptest::prelude::*;

const SHAPED: &str = "0000,80x24,0,0{50x24,0,0,1,29x24,51,0[29x10,51,0,2,29x13,51,11,3]}";

fn panes(layout: &str) -> Vec<u32> {
    parse(layout).expect("parses").panes()
}

/// The layout's cells without their panes, as `select-layout` reads them.
fn cells(layout: &str) -> String {
    let mut root = parse(layout).expect("parses");
    rename(&mut root, &mut std::iter::repeat(0));
    serialize(&root)
}

#[test]
fn focusing_a_pane_of_the_column_trades_places_with_the_main_one_and_keeps_every_cell() {
    assert_eq!(MainColumn.arrange(SHAPED, 1, None), None);
    let shape = MainColumn.arrange(SHAPED, 3, None).expect("a new shape");
    assert_eq!(panes(&shape), vec![3, 2, 1]);
    assert_eq!(cells(&shape), cells(SHAPED));
}

#[test]
fn a_resize_keeps_the_shape_and_moves_no_pane() {
    let shape = MainColumn
        .arrange(SHAPED, 1, Some((160, 48)))
        .expect("fitted");
    assert_eq!(panes(&shape), panes(SHAPED));
    let root = parse(&shape).expect("parses");
    assert_eq!((root.w(), root.h()), (160, 48));
    assert!(has_main_and_column(&root));
}

/// Closing the main pane leaves tmux with the column alone.
#[test]
fn a_column_left_without_its_main_pane_is_laid_out_anew_around_the_active_one() {
    let left = "0000,80x24,0,0[80x10,0,0,2,80x13,0,11,3]";
    let shape = MainColumn.arrange(left, 3, None).expect("a new shape");
    assert_eq!(panes(&shape), vec![3, 2]);
    assert!(has_main_and_column(&parse(&shape).expect("parses")));
    assert_eq!(MainColumn.arrange("0000,80x24,0,0,1", 1, None), None);
}

#[test]
fn a_window_too_short_for_the_column_is_left_alone() {
    let rows = "0000,80x5,0,0[80x1,0,0,1,80x1,0,2,2,80x1,0,4,3]";
    assert!(MainColumn.arrange(rows, 1, None).is_some());
    let four = "0000,80x5,0,0{20x5,0,0,1,19x5,21,0,2,19x5,41,0,3,19x5,61,0,4}";
    assert_eq!(MainColumn.arrange(four, 1, None), None);
}

#[test]
fn the_column_is_drawn_fainter_and_its_panes_can_be_dragged_between_each_other() {
    let drawing = MainColumn.draw(SHAPED, 1).expect("a drawing");
    assert_eq!(drawing.looks.keys().copied().collect::<Vec<_>>(), [2, 3]);
    let over: Vec<_> = drawing
        .slots
        .iter()
        .map(|s| (s.over.y, s.over.height))
        .collect();
    // The second pane's header is on the border over its cell, row 10.
    assert_eq!(over, [(0.0, 5.0), (5.0, 12.0), (17.0, 7.0)]);
    assert_eq!(drawing.drags[1].not, [1, 2]);
    assert_eq!(MainColumn.draw("0000,80x24,0,0,1", 1), None);
}

#[test]
fn a_pane_of_the_column_lands_before_the_place_it_is_dropped_at() {
    let landed = MainColumn.land(SHAPED, 1, 3, 0).expect("landed");
    assert_eq!(panes(&landed), vec![1, 3, 2]);
    assert_eq!(cells(&landed), cells(SHAPED));
    assert_eq!(MainColumn.arrange(&landed, 1, None), None);
    assert_eq!(
        panes(&MainColumn.land(SHAPED, 1, 2, 2).expect("landed")),
        vec![1, 3, 2]
    );
    for (pane, place) in [(3, 1), (3, 2), (2, 0), (2, 1), (1, 0), (2, 9)] {
        assert_eq!(
            MainColumn.land(SHAPED, 1, pane, place),
            None,
            "{pane} at {place}"
        );
    }
}

proptest! {
    /// Whatever the window's size and number of panes: the answer holds each
    /// pane once with the active one as the main pane, and is in shape, so
    /// the `%layout-change` it causes asks for nothing more.
    #[test]
    fn an_arranged_window_settles(
        count in 2u32..8, cols in 20u32..200, rows in 16u32..80, pick in 0u32..8,
    ) {
        let order: Vec<u32> = (0..count).collect();
        let layout = serialize(&laid_out(&order, cols, rows).expect("fits"));
        let active = pick % count;
        let shape = MainColumn.arrange(&layout, active, None);
        prop_assert_eq!(shape.is_none(), active == 0);
        if let Some(shape) = shape {
            let mut now = panes(&shape);
            prop_assert_eq!(now[0], active);
            prop_assert_eq!(MainColumn.arrange(&shape, active, None), None);
            now.sort_unstable();
            prop_assert_eq!(now, order);
        }
    }
}
