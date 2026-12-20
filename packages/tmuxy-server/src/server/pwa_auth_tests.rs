use axum::http::{Method, StatusCode};
use axum::response::IntoResponse;
use tower::ServiceExt;

use super::*;

fn loopback() -> HostPolicy {
    HostPolicy::Loopback { allowed: vec![] }
}

fn served_app(password: Option<&str>) -> axum::Router {
    let app = crate::state::api_routes(loopback())
        .fallback(serve_embedded)
        .with_state(Arc::new(AppState::default()));
    delivery::compressed(with_optional_auth(
        app,
        password.map(str::to_string),
        loopback(),
    ))
}

/// The app as `serve` assembles it, backed by the checked-in `public/` files
/// (plus a synthetic `index.html`) so tests verify real 200 responses even
/// when `packages/tmuxy-ui/dist/` is an empty CI placeholder.
fn served_app_with_public_assets(password: Option<&str>) -> axum::Router {
    let public_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tmuxy-ui/public");
    let app = crate::state::api_routes(loopback())
        .fallback(
            move |method: Method, uri: axum::http::Uri, headers: axum::http::HeaderMap| {
                let public_dir = public_dir.clone();
                async move {
                    let response = if let Some(not_found) = api_not_found(uri.path()) {
                        not_found
                    } else if method != Method::GET && method != Method::HEAD {
                        StatusCode::METHOD_NOT_ALLOWED.into_response()
                    } else {
                        let path = uri.path().trim_start_matches('/');
                        let path = if path.is_empty() { "index.html" } else { path };
                        bundle_file(path, &headers, |name| {
                            if name == "index.html" {
                                return Some(b"<!doctype html><title>tmuxy</title>".to_vec());
                            }
                            if name.contains("..") || name.starts_with('/') {
                                return None;
                            }
                            std::fs::read(public_dir.join(name)).ok()
                        })
                    };
                    with_app_headers(response, APP_CSP)
                }
            },
        )
        .with_state(Arc::new(AppState::default()));
    delivery::compressed(with_optional_auth(
        app,
        password.map(str::to_string),
        loopback(),
    ))
}

fn probe(method: Method, target: &str) -> axum::http::Request<axum::body::Body> {
    let mut request = axum::http::Request::builder()
        .method(method)
        .uri(target)
        .header("host", "localhost:9000")
        .body(axum::body::Body::empty())
        .unwrap();
    request
        .extensions_mut()
        .insert(axum::extract::ConnectInfo(std::net::SocketAddr::from((
            [127, 0, 0, 1],
            55555,
        ))));
    request
}

/// iOS fetches the home-screen icon and browsers fetch `<link rel="manifest">`
/// without HTTP Basic credentials: serving those static PWA files without auth
/// keeps the installed icon and manifest working while every private route,
/// HTML page, API path, traversal attempt and non-read method stays 401.
#[tokio::test]
async fn with_a_password_pwa_manifest_and_icons_are_served_without_auth() {
    let app = served_app_with_public_assets(Some("s3cret"));

    for target in [
        "/manifest.webmanifest",
        "/apple-touch-icon.png",
        "/icon-192.png",
        "/icon-512.png",
        "/icon-maskable-192.png",
        "/icon-maskable-512.png",
        "/favicon.ico",
        "/favicon.svg",
    ] {
        let get_resp = app
            .clone()
            .oneshot(probe(Method::GET, target))
            .await
            .unwrap();
        assert_eq!(
            get_resp.status(),
            StatusCode::OK,
            "GET {target} should return 200 without auth"
        );
        assert_eq!(
            get_resp
                .headers()
                .get(axum::http::header::CONTENT_SECURITY_POLICY)
                .and_then(|v| v.to_str().ok()),
            Some(APP_CSP),
            "{target} missing APP_CSP"
        );
        let body = axum::body::to_bytes(get_resp.into_body(), 1024 * 1024)
            .await
            .unwrap();
        assert!(!body.is_empty(), "GET {target} returned an empty body");

        let head_resp = app
            .clone()
            .oneshot(probe(Method::HEAD, target))
            .await
            .unwrap();
        assert_eq!(
            head_resp.status(),
            StatusCode::OK,
            "HEAD {target} should return 200 without auth"
        );

        let embedded_resp = served_app(Some("s3cret"))
            .oneshot(probe(Method::GET, target))
            .await
            .unwrap();
        assert_ne!(
            embedded_resp.status(),
            StatusCode::UNAUTHORIZED,
            "served_app challenged {target}"
        );

        for method in [Method::POST, Method::PUT, Method::DELETE] {
            let resp = app
                .clone()
                .oneshot(probe(method.clone(), target))
                .await
                .unwrap();
            assert_eq!(
                resp.status(),
                StatusCode::UNAUTHORIZED,
                "{method} {target} must still require auth"
            );
        }
    }

    for protected in [
        "/",
        "/index.html",
        "/api/images/1/0",
        "/api/nope",
        "/events",
        "/commands",
        "/mcp",
        "/trace",
        "/sw.js",
        "/kindle-redirect.js",
        "/themes/default.css",
        "/custom.css",
        "/icon-../etc/passwd",
        "/icon-%2e%2e/etc/passwd",
        "/icon-999.png",
        "/icon-192.png/extra",
        "//manifest.webmanifest",
        "/manifest.webmanifest/",
    ] {
        let resp = app
            .clone()
            .oneshot(probe(Method::GET, protected))
            .await
            .unwrap();
        assert_eq!(
            resp.status(),
            StatusCode::UNAUTHORIZED,
            "{protected} must still return 401 without auth"
        );
        assert!(
            resp.headers()
                .get(axum::http::header::WWW_AUTHENTICATE)
                .is_some(),
            "{protected} missing WWW-Authenticate"
        );
    }

    for target in ["/manifest.webmanifest", "/icon-192.png"] {
        let mut req = probe(Method::GET, target);
        req.headers_mut()
            .insert("sec-fetch-site", "cross-site".parse().unwrap());
        let resp = app.clone().oneshot(req).await.unwrap();
        assert_eq!(
            resp.status(),
            StatusCode::FORBIDDEN,
            "cross-site {target} should be forbidden"
        );
    }
}

#[test]
fn missing_public_pwa_asset_returns_404_instead_of_index_html() {
    let build = |name: &str| (name == "index.html").then(|| b"<title>tmuxy</title>".to_vec());
    for name in [
        "icon-192.png",
        "manifest.webmanifest",
        "apple-touch-icon.png",
    ] {
        let resp = bundle_file(name, &axum::http::HeaderMap::new(), build);
        assert_eq!(
            resp.status(),
            StatusCode::NOT_FOUND,
            "missing {name} must not fall back to index.html"
        );
    }
}
