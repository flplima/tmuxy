//! [`key_writes`]: an Enter after text goes in a write of its own.

use super::*;

#[test]
fn an_enter_after_text_goes_in_a_write_of_its_own() {
    let k = |words: &[&str]| words.iter().map(|w| w.to_string()).collect::<Vec<_>>();
    assert_eq!(key_writes(&keys()), vec![k(&["npm test"]), k(&["Enter"])]);
    assert_eq!(key_writes(&k(&["Enter"])), vec![k(&["Enter"])]);
    assert_eq!(key_writes(&k(&["C-c"])), vec![k(&["C-c"])]);
    assert_eq!(
        key_writes(&k(&["y", "C-m", "ls", "-la", "Enter", "Enter"])),
        vec![
            k(&["y"]),
            k(&["C-m"]),
            k(&["ls", "-la"]),
            k(&["Enter"]),
            k(&["Enter"])
        ]
    );
    assert_eq!(key_writes(&k(&["q"])), vec![k(&["q"])]);
}

#[tokio::test]
async fn the_text_lands_before_its_enter_each_through_the_guard() {
    let tmux = Fake::new(None);
    let started = tokio::time::Instant::now();
    deliver_keys(&tmux, &pane(), &keys()).await.unwrap();
    assert!(started.elapsed() >= ENTER_PAUSE);

    let guarded: Vec<String> = tmux
        .log()
        .into_iter()
        .filter(|c| c.starts_with("if-shell"))
        .collect();
    assert_eq!(guarded.len(), 2, "{guarded:?}");
    assert!(guarded[0].contains("'--' 'npm test'"), "{guarded:?}");
    assert!(!guarded[0].contains("Enter"), "{guarded:?}");
    assert!(guarded[1].contains("'--' 'Enter'"), "{guarded:?}");
}
