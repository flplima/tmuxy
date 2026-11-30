use super::super::holds_question;
use base64::Engine as _;

/// A close asks first over a pane holding a question, as the client counts
/// it: a send's (no `kind`) and a `pane ask` do, a restore's offer does not.
#[test]
fn a_question_holds_the_pane_and_an_offer_does_not() {
    let encode = |value: serde_json::Value| {
        base64::engine::general_purpose::STANDARD.encode(value.to_string())
    };
    let send = encode(serde_json::json!({ "token": "t", "caller": "claude", "keys": ["ls"] }));
    let question = encode(serde_json::json!({ "token": "t", "kind": "question" }));
    let offer = encode(serde_json::json!({ "token": "t", "kind": "offer", "command": "make" }));
    assert!(holds_question(&send));
    assert!(holds_question(&question));
    assert!(holds_question("not base64 at all"));
    assert!(!holds_question(&offer));
    assert!(!holds_question(""));
    assert!(!holds_question("  \n"));
}
