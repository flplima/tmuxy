use super::super::tests::{listed, marked, response, window_row};
use super::*;
use crate::constants::tmux_formats::{RowBuilder, TmuxList, WindowColumn};
use crate::layout::{checksum, first_level_heights, PaneTree};

/// An old stack in a 32-row window, its last row open: two rows folded over
/// a row that is two panes stacked, the upper one twice the lower.
fn folded() -> String {
    let body = "80x32,0,0[80x2,0,0,1,80x1,0,3,2,80x27,0,5[80x18,0,5,3,80x8,0,24,4]]";
    format!("{:04x},{body}", checksum(body))
}

fn tab(id: &str, index: u32, layout: &str) -> RowBuilder<WindowColumn> {
    window_row(id, index, index == 0, "shell")
        .set(WindowColumn::WindowType, "tab")
        .set(WindowColumn::LegacyStack, "1")
        .set(WindowColumn::Layout, layout)
}

/// The aggregator's own commands a step sends.
fn sent(step: &StepResult) -> Vec<String> {
    step.effects
        .iter()
        .filter_map(|effect| match effect {
            SideEffect::Send { commands, .. } => Some(commands.clone()),
            _ => None,
        })
        .flatten()
        .collect()
}

fn list_windows(agg: &mut StateAggregator, rows: &[String]) -> Vec<String> {
    sent(&listed(agg, TmuxList::Windows, &rows.join("\n")))
}

fn repairs(lines: &[String]) -> Vec<&String> {
    lines
        .iter()
        .filter(|l| l.contains("@tmuxy-collapsible"))
        .collect()
}

fn claims(lines: &[String]) -> Vec<&String> {
    lines.iter().filter(|l| l.contains(NOTICE_CLAIM)).collect()
}

/// The layout a repair line sets.
fn set_layout(line: &str) -> Option<&str> {
    line.split("select-layout -t ").nth(1)?.split('\'').nth(1)
}

fn shown(step: &StepResult) -> Vec<String> {
    step.effects
        .iter()
        .filter_map(|effect| match effect {
            SideEffect::Notify(Notice::Message(text)) => Some(text.clone()),
            _ => None,
        })
        .collect()
}

/// The token the claim line writes.
fn claimed(line: &str) -> &str {
    let rest = line
        .split(&format!("{NOTICE_CLAIM} "))
        .nth(1)
        .expect("a claim");
    rest.split_whitespace().next().expect("a token")
}

#[test]
fn an_old_stack_has_its_rows_evened_its_nested_panes_kept_and_the_option_unset() {
    let mut agg = StateAggregator::new();
    let lines = list_windows(&mut agg, &[tab("@1", 0, &folded()).build()]);
    let repair = repairs(&lines);
    assert_eq!(repair.len(), 1, "{lines:?}");
    assert!(
        repair[0].starts_with("if-shell -F -t @1 '#{@tmuxy-collapsible}' { select-layout -t @1 '"),
        "{repair:?}"
    );
    assert!(
        repair[0].ends_with(" ; set-option -wu -t @1 @tmuxy-collapsible }"),
        "{repair:?}"
    );
    let layout = set_layout(repair[0]).expect("a layout");
    assert_eq!(first_level_heights(layout), Some(vec![10, 10, 10]));
    let (before, after) = (parse(&folded()).unwrap(), parse(layout).unwrap());
    assert_eq!(after.panes(), before.panes(), "no pane lost or moved");
    assert_eq!(PaneTree::from(&after), PaneTree::from(&before));
    let Node::Split { children, .. } = &after else {
        panic!("{layout}")
    };
    let Node::Split { children: pair, .. } = &children[2] else {
        panic!("{layout}")
    };
    assert!(
        pair[0].h() > pair[1].h(),
        "nested proportions kept: {layout}"
    );

    // Told once, ahead of the repair.
    let claim = claims(&lines);
    assert_eq!(claim.len(), 2, "{lines:?}");
    let at = |line: &String| lines.iter().position(|l| l == line);
    assert!(at(claim[1]) < at(repair[0]), "{lines:?}");
}

#[test]
fn a_zoomed_old_stack_waits_until_it_unzooms() {
    let mut agg = StateAggregator::new();
    let lines = list_windows(
        &mut agg,
        &[tab("@1", 0, &folded()).set(WindowColumn::Zoomed, 1).build()],
    );
    assert!(repairs(&lines).is_empty(), "{lines:?}");
    assert!(claims(&lines).is_empty(), "{lines:?}");

    let unzoomed = agg.process_event(ControlModeEvent::LayoutChange {
        window_id: crate::ids::test_ids::wid("@1"),
        layout: folded(),
        visible_layout: folded(),
        flags: "*".to_string(),
    });
    let repair = repairs(&unzoomed.commands);
    assert_eq!(repair.len(), 1, "{:?}", unzoomed.commands);
    assert_eq!(
        first_level_heights(set_layout(repair[0]).expect("a layout")),
        Some(vec![10, 10, 10])
    );
}

#[test]
fn an_old_stack_a_plugin_layout_arranges_only_loses_the_option() {
    let mut agg = StateAggregator::new();
    let lines = list_windows(
        &mut agg,
        &[tab("@1", 0, &folded())
            .set(WindowColumn::LayoutTag, "stack.panes")
            .build()],
    );
    assert_eq!(
        repairs(&lines),
        ["if-shell -F -t @1 '#{@tmuxy-collapsible}' { set-option -wu -t @1 @tmuxy-collapsible }"]
    );
    assert!(claims(&lines).is_empty(), "{lines:?}");
}

#[test]
fn two_old_stacks_are_one_notice_shown_only_by_the_monitor_whose_claim_holds() {
    let mut agg = StateAggregator::new();
    let rows = [
        tab("@1", 0, &folded()).build(),
        tab("@2", 1, &folded()).build(),
    ];
    let lines = list_windows(&mut agg, &rows);
    assert_eq!(repairs(&lines).len(), 2, "{lines:?}");
    let claim = claims(&lines);
    assert_eq!(claim.len(), 2, "{lines:?}");
    assert!(
        claim[0].starts_with("if-shell -F '#{==:#{@tmuxy-stack-notice},}' { set-option -g "),
        "{claim:?}"
    );
    assert!(claim[1].starts_with("display-message -p '"), "{claim:?}");
    let token = claimed(claim[0]).to_string();

    // A list already on its way when the repairs went still shows the
    // option: the repairs are sent again, guarded, and the notice is not.
    let again = list_windows(&mut agg, &rows);
    assert_eq!(repairs(&again).len(), 2, "{again:?}");
    assert!(claims(&again).is_empty(), "{again:?}");

    let read = |agg: &mut StateAggregator, value: &str| {
        let line = marked(agg, NOTICE_MARKER, value);
        agg.step(response(&line, true))
    };
    assert_eq!(shown(&read(&mut agg, &token)), [NOTICE_TEXT]);
    assert!(shown(&read(&mut agg, "another-monitors-token")).is_empty());
}

#[test]
fn a_server_with_no_old_stack_is_sent_nothing_for_one() {
    let mut agg = StateAggregator::new();
    let row = window_row("@1", 0, true, "shell")
        .set(WindowColumn::WindowType, "tab")
        .set(WindowColumn::Layout, folded())
        .build();
    let lines = list_windows(&mut agg, &[row]);
    assert!(repairs(&lines).is_empty(), "{lines:?}");
    assert!(claims(&lines).is_empty(), "{lines:?}");
}

/// Any rows tmux can hold come back evened with every pane in its place and
/// a checksum tmux takes.
#[test]
fn evened_rows_keep_every_pane_and_a_good_checksum() {
    for rows in 1u32..6 {
        for height in [rows * 2, 24, 61] {
            let total = height * rows + rows - 1;
            let mut y = 0;
            let cells: Vec<String> = (0..rows)
                .map(|k| {
                    let h = if k + 1 == rows { total - y } else { 1 + k % 2 };
                    let cell = format!("80x{h},0,{y},{k}");
                    y += h + 1;
                    cell
                })
                .collect();
            let body = format!("80x{total},0,0[{}]", cells.join(","));
            let Some(even) = even_first_level(&format!("{:04x},{body}", checksum(&body))) else {
                continue;
            };
            let node = parse(&even).expect("parses");
            assert_eq!(node.panes(), (0..rows).collect::<Vec<_>>(), "{even}");
            assert!(node.is_sound(), "{even}");
            let (head, body) = even.split_once(',').expect("a checksum");
            assert_eq!(head, format!("{:04x}", checksum(body)));
        }
    }
}
