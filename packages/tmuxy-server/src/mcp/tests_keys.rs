//! What `pane_send_keys` refuses as its arguments are read, before any
//! session or pane is looked up.

use super::tests::{app, json_body, rpc};
use serde_json::json;
use tower::ServiceExt;

/// A control byte in typed keys draws as nothing in the question and runs as
/// its control key, so the question would show one command and the shell
/// would run another: refused before any pane is looked up or asked.
#[tokio::test]
async fn a_send_whose_keys_hold_a_control_character_is_refused() {
    let response = app()
        .oneshot(rpc(
            "/mcp",
            json!({
                "jsonrpc": "2.0", "id": 4, "method": "tools/call",
                "params": {
                    "name": "pane_send_keys",
                    "arguments": { "pane": "%1", "keys": ["echo \u{15}rm -rf ~/work", "Enter"] },
                },
            }),
        ))
        .await
        .unwrap();
    let body = json_body(response).await;
    assert_eq!(body["error"]["code"], -32602, "{body}");
    let message = body["error"]["message"].as_str().unwrap_or("");
    assert!(message.contains("control character U+0015"), "{body}");
    assert!(message.contains("nothing sent"), "{body}");
}
