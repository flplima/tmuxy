use super::*;

// Reported by tmux 3.7c for a 159x48 window split right, then the right
// half split below — checksum included, so serialising must reproduce it.
const MANUAL: &str = "adc3,159x48,0,0{79x48,0,0,0,79x48,80,0[79x24,80,0,1,79x23,80,25,2]}";

#[test]
fn round_trips_the_manual_example_with_its_checksum() {
    let node = parse(MANUAL).expect("parses");
    assert_eq!(serialize(&node), MANUAL);
    let bare = parse("159x48,0,0,1").expect("parses");
    assert_eq!(
        serialize(&bare),
        format!("{:04x},159x48,0,0,1", checksum("159x48,0,0,1"))
    );
}

/// tmux 3.8 prints `#{window_layout}` as JSON, which no older tmux's
/// `select-layout` takes. The same 80x20 window (a row above a
/// side-by-side pair), as tmux 3.8 printed it and as tmux 3.4 printed it:
/// the JSON comes out as exactly the 3.4 string, checksum and all.
#[test]
fn tmux_3_8_json_layout_becomes_the_classic_string() {
    let json = r#"{"V":2,"L":{"t":"v","w":80,"h":20,"x":0,"y":0,"c":[{"t":"p","w":80,"h":10,"x":0,"y":0,"l":1,"i":0,"I":"%0"},{"t":"h","w":80,"h":9,"x":0,"y":11,"c":[{"t":"p","w":40,"h":9,"x":0,"y":11,"l":0,"i":1,"I":"%1"},{"t":"p","w":39,"h":9,"x":41,"y":11,"a":true,"i":2,"I":"%2"}]}]}}"#;
    let tmux_3_4 = "72ca,80x20,0,0[80x10,0,0,0,80x9,0,11{40x9,0,11,1,39x9,41,11,2}]";
    assert_eq!(
        parse_json(json).map(|n| serialize(&n)).as_deref(),
        Some(tmux_3_4)
    );
    assert_eq!(parse(json), parse(tmux_3_4));
    assert_eq!(parse_json(r#"{"V":2}"#), None);
    assert_eq!(parse_json("not json"), None);
}

#[test]
fn collapses_every_first_level_row_but_the_active_one() {
    // Three stacked rows of 10 in a 32-row window; the middle row is a
    // side-by-side pair.
    let layout = "0000,80x32,0,0[80x10,0,0,1,80x10,0,11{40x10,0,11,2,39x10,41,11,3},80x10,0,22,4]";
    let out = collapse_first_level(layout, 3).expect("relayout");
    let node = parse(&out).expect("parses back");
    assert_eq!(first_level_heights(&out), Some(vec![2, 27, 1]));
    let Node::Split { children, .. } = &node else {
        panic!()
    };
    let Node::Split { children: pair, .. } = &children[1] else {
        panic!()
    };
    assert_eq!(pair.iter().map(Node::w).collect::<Vec<_>>(), vec![40, 39]);
    assert!(pair.iter().all(|c| c.h() == 27));
    let Node::Leaf { y, .. } = &children[2] else {
        panic!()
    };
    assert_eq!(*y, 31);
    assert_eq!(collapse_first_level(&out, 3), None);
    assert_eq!(collapse_first_level(&out, 2), None);
}

#[test]
fn tmux_keeping_a_status_line_on_the_top_row_counts_as_in_shape() {
    // [2, 27, 1] is the shape asked for, so there is nothing to send.
    let layout = "0000,80x32,0,0[80x2,0,0,1,80x27,0,3,2,80x1,0,31,3]";
    assert_eq!(collapse_first_level(layout, 2), None);
}

#[test]
fn the_top_row_keeps_a_line_of_its_own_to_show() {
    // The reported bug: the first pane of a stack was a bare header with
    // no content under it (see `collapsed_height`).
    let layout = "0000,80x32,0,0[80x10,0,0,1,80x10,0,11,2,80x10,0,22,3]";
    let out = collapse_first_level(layout, 3).expect("relayout");
    assert_eq!(first_level_heights(&out), Some(vec![2, 1, 27]));

    // And when the top row is the active one it is simply the big row —
    // no extra line, it has plenty.
    let out = collapse_first_level(layout, 1).expect("relayout");
    assert_eq!(first_level_heights(&out), Some(vec![28, 1, 1]));
}

#[test]
fn a_nested_stack_collapses_to_one_row_per_pane() {
    let layout = "0000,80x32,0,0[80x15,0,0[80x7,0,0,1,80x7,0,8,2],80x16,0,16,3]";
    let out = collapse_first_level(layout, 3).expect("relayout");
    // One row per stacked pane, one separator between them, and one more
    // for the status line the top row's border takes.
    assert_eq!(first_level_heights(&out), Some(vec![4, 27]));
}

#[test]
fn nothing_to_do_for_side_by_side_roots_or_foreign_panes() {
    assert_eq!(collapse_first_level(MANUAL, 1), None);
    let layout = "0000,80x32,0,0[80x15,0,0,1,80x16,0,16,2]";
    assert_eq!(collapse_first_level(layout, 9), None);
}

#[test]
fn evens_the_first_level_out_and_leaves_nested_proportions() {
    let layout = "0000,80x32,0,0[80x1,0,0,1,80x28,0,2{40x28,0,2,2,39x28,41,2,3},80x1,0,31,4]";
    let out = even_first_level(layout).expect("relayout");
    assert_eq!(first_level_heights(&out), Some(vec![10, 10, 10]));
    assert_eq!(even_first_level(&out), None);
}

#[test]
fn refuses_a_window_too_short_for_its_rows() {
    let layout = "0000,80x3,0,0[80x1,0,0,1,80x1,0,2,2]";
    assert_eq!(collapse_first_level(layout, 1), None);
    assert_eq!(even_first_level(layout), None);
}

/// `n` full-width rows of 1 line under the first's header, the last open: a
/// stack as `collapse_first_level` leaves it in a window `rows` tall.
fn stack_of(n: u32, rows: u32) -> String {
    let mut cells = Vec::new();
    let mut y = 0;
    for k in 0..n {
        let h = if k == n - 1 {
            rows - y
        } else if k == 0 {
            2
        } else {
            1
        };
        cells.push(format!("80x{h},0,{y},{k}"));
        y += h + 1;
    }
    format!("0000,80x{rows},0,0[{}]", cells.join(","))
}

#[test]
fn a_stack_is_two_lines_taller_for_every_folded_row_past_the_first() {
    // One folded row: its header and its line are the fold area itself.
    assert_eq!(fold_extra_rows(&stack_of(2, 40), 1), 0);
    assert_eq!(fold_extra_rows(&stack_of(4, 40), 3), 4);
    // 40 rows on screen, 5 folded: a window of 48, the open row 37 lines.
    assert_eq!(fold_extra_rows(&stack_of(6, 40), 5), 8);
    // Which row is open does not matter, only how many are folded.
    assert_eq!(fold_extra_rows(&stack_of(6, 40), 0), 8);
    assert_eq!(fold_extra_rows(&stack_of(6, 40), 2), 8);
}

#[test]
fn a_folded_row_of_rows_adds_its_own_minimum_less_one() {
    // The top row is two panes stacked (a minimum of three lines), folded.
    let layout = "0000,80x32,0,0[80x15,0,0[80x7,0,0,1,80x7,0,8,2],80x16,0,16,3]";
    assert_eq!(fold_extra_rows(layout, 3), 2);
    // A folded row of two panes side by side is one line, as a single pane.
    let side = "0000,80x32,0,0[80x15,0,0{40x15,0,0,1,39x15,41,0,2},80x16,0,16,3]";
    assert_eq!(fold_extra_rows(side, 3), 0);
}

#[test]
fn no_extra_rows_outside_a_stack() {
    assert_eq!(fold_extra_rows(MANUAL, 1), 0);
    assert_eq!(fold_extra_rows("0000,80x32,0,0,1", 1), 0);
    assert_eq!(fold_extra_rows(&stack_of(3, 40), 9), 0);
}

#[test]
fn collapses_at_the_size_the_window_is_about_to_take() {
    // Five rows folded over the open one in a 40-row window, resized to 48:
    // the folded rows keep their lines and the open row takes the rest.
    let out = collapse_first_level_at(&stack_of(6, 40), 5, Some((80, 48))).expect("relayout");
    assert_eq!(first_level_heights(&out), Some(vec![2, 1, 1, 1, 1, 37]));
    let Some(Node::Split { h, .. }) = parse(&out) else {
        panic!()
    };
    assert_eq!(h, 48);
    // Already in shape at the old size, it is still sent for the new one.
    let tall = collapse_first_level(&stack_of(6, 48), 5);
    assert_eq!(tall, None);
    assert!(collapse_first_level_at(&stack_of(6, 48), 5, Some((80, 48))).is_some());
}
