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

/// Five rows whose cells name the panes in the order `4, 0, 1, 2, 3`: the
/// layout a move asks for.
fn reordered() -> RowMove {
    let body = "80x24,0,0[80x4,0,0,4,80x4,0,5,0,80x4,0,10,1,80x4,0,15,2,80x4,0,20,3]";
    RowMove::to(format!("{:04x},{body}", checksum(body))).expect("parses")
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
    let moved = reordered();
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
    let moved = reordered();
    let commands = row_move_commands("@1", &moved, &moved.order, Some(4)).expect("commands");
    assert_eq!(
        commands,
        vec![format!("select-layout -t @1 '{}'", moved.layout)]
    );
}

#[test]
fn no_commands_when_the_listed_panes_are_not_the_layouts() {
    let moved = reordered();
    assert_eq!(
        row_move_commands("@1", &moved, &[0, 1, 2, 3], Some(4)),
        None
    );
    assert_eq!(
        row_move_commands("@1", &moved, &[0, 1, 2, 3, 9], Some(4)),
        None
    );
}
