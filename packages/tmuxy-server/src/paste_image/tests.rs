use std::path::Path;

use axum::body::Body;
use axum::http::Request;
use axum::Router;
use tower::ServiceExt;

use super::*;

/// A whole 1×1 grey PNG.
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\
    \0\0\0\x0dIHDR\0\0\0\x01\0\0\0\x01\x08\0\0\0\0\x3a\x7e\x9b\x55\
    \0\0\0\x0aIDAT\x78\x9c\x63\x60\0\0\0\x02\0\x01\x48\xaf\xa4\x71\
    \0\0\0\0IEND\xae\x42\x60\x82";

#[tokio::test]
async fn the_route_answers_a_good_image_with_the_path_it_wrote() {
    let app = Router::new()
        .route("/api/paste-image", route())
        .with_state(Arc::new(AppState::default()));
    let post = |content_type: &str, body: Vec<u8>| {
        let request = Request::post("/api/paste-image")
            .header("content-type", content_type)
            .body(Body::from(body))
            .unwrap();
        app.clone().oneshot(request)
    };

    let response = post("image/svg+xml", PNG.to_vec()).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);

    let response = post("image/jpeg", PNG.to_vec()).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);

    let response = post("image/png", vec![0; MAX_BYTES + 1]).await.unwrap();
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);

    let response = post("image/png", PNG.to_vec()).await.unwrap();
    assert_eq!(response.status(), StatusCode::CREATED);
    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let answer: serde_json::Value = serde_json::from_slice(&body).unwrap();
    let path = Path::new(answer["path"].as_str().unwrap());
    assert_eq!(path.extension().unwrap(), "png");
    assert_eq!(std::fs::read(path).unwrap(), PNG);
}
