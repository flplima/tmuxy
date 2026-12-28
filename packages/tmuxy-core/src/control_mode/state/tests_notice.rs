use super::*;

/// A notice written on a tmux with no `%message`: shown once, cleaned like
/// one, and never the value that was there before this client came.
#[test]
fn a_notice_is_shown_and_the_one_left_from_before_the_attach_is_not() {
    let mut agg = StateAggregator::new();
    let mut shown = |value: &str| -> Vec<String> {
        agg.step(ControlModeEvent::SessionSubscriptionChanged {
            name: crate::constants::tmux_formats::NOTICE_SUBSCRIPTION_NAME.to_string(),
            value: value.to_string(),
        })
        .effects
        .into_iter()
        .filter_map(|effect| match effect {
            SideEffect::Notify(Notice::Message(text)) => Some(text),
            _ => None,
        })
        .collect()
    };
    assert!(shown("a1:said before").is_empty());
    assert_eq!(shown("b2:plugin x: it failed"), ["plugin x: it failed"]);
    assert_eq!(shown("c3:a\tb\u{7}c"), ["a bc"]);
    assert!(shown("").is_empty(), "the option unset says nothing");
    assert!(shown("no token").is_empty());
}
