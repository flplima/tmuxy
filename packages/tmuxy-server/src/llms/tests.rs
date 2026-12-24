use super::*;
use crate::request_guard::HostPolicy;
use crate::state::{api_routes, AppState};
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use std::sync::Arc;
use tower::ServiceExt;

/// Every command `docs/CLI.md` has a section for, by name.
fn documented_commands() -> Vec<&'static str> {
    CLI_REFERENCE
        .lines()
        .filter_map(|line| line.strip_prefix("## `tmuxy "))
        .filter_map(|rest| rest.strip_suffix('`'))
        .collect()
}

#[test]
fn every_tool_and_every_cli_command_is_listed() {
    let text = render();
    let tools = crate::mcp::listed_tools();
    assert!(!tools.is_empty());
    for tool in tools {
        let name = tool["name"].as_str().unwrap();
        let line = text
            .lines()
            .find(|line| line.starts_with(&format!("- `{name}`")))
            .unwrap_or_else(|| panic!("tool {name} is not listed:\n{text}"));
        let read_only = tool["annotations"]["readOnlyHint"] == true;
        assert_eq!(line.contains("(read-only)"), read_only, "{line}");
    }

    let commands = documented_commands();
    assert!(commands.len() > 10, "{commands:?}");
    for command in commands {
        assert!(
            text.contains(&format!("- `tmuxy {command}`: ")),
            "command {command} is not listed:\n{text}"
        );
    }
}

#[test]
fn it_names_this_version_and_fits_an_agent_context() {
    let text = render();
    assert!(
        text.starts_with(&format!("# tmuxy {VERSION}\n\n> ")),
        "{text}"
    );
    assert!(text.contains("https://tmuxy.sh/llms.txt"));
    assert!(text.len() < 6 * 1024, "{} bytes", text.len());
}

/// It comes before whatever the frontend fallback serves, in either mode,
/// and only for a read.
#[tokio::test]
async fn the_route_answers_plain_text_ahead_of_the_frontend() {
    let app = api_routes(HostPolicy::Loopback { allowed: vec![] })
        .fallback(|| async { "<!doctype html>" })
        .with_state(Arc::new(AppState::default()));
    let get = Request::get("/llms.txt")
        .header("host", "localhost:9000")
        .body(Body::empty())
        .unwrap();
    let response = app.clone().oneshot(get).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        response.headers()[axum::http::header::CONTENT_TYPE],
        "text/plain; charset=utf-8"
    );
    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert_eq!(std::str::from_utf8(&body).unwrap(), render());

    let post = Request::post("/llms.txt")
        .header("host", "localhost:9000")
        .header("origin", "http://localhost:9000")
        .header("sec-fetch-site", "same-origin")
        .body(Body::empty())
        .unwrap();
    let response = app.oneshot(post).await.unwrap();
    assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
}
