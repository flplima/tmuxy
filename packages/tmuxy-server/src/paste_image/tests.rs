use std::fs::File;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

fn png_sized(width: u32, height: u32) -> Vec<u8> {
    let mut png = PNG.to_vec();
    png[16..20].copy_from_slice(&width.to_be_bytes());
    png[20..24].copy_from_slice(&height.to_be_bytes());
    png
}

#[test]
fn the_header_check_takes_a_png_up_to_forty_megapixels() {
    assert!(valid_png_header(PNG));
    assert!(valid_png_header(&png_sized(8000, 5000)));

    assert!(!valid_png_header(&png_sized(8000, 5001)));
    assert!(!valid_png_header(&png_sized(u32::MAX, u32::MAX)));
    assert!(!valid_png_header(&png_sized(0, 1)));
    assert!(!valid_png_header(&png_sized(1, 0)));
    assert!(!valid_png_header(&PNG[..32]));
    let mut wrong_signature = PNG.to_vec();
    wrong_signature[1] = b'J';
    assert!(!valid_png_header(&wrong_signature));
}

/// Modification times are set by hand: saves this close together can share one.
fn set_age(path: &Path, modified: SystemTime) {
    File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(modified)
        .unwrap();
}

fn second(n: usize) -> SystemTime {
    UNIX_EPOCH + Duration::from_secs(n as u64)
}

#[test]
fn a_full_store_replaces_its_oldest_screenshots() {
    let store = PasteImages::default();
    let paths: Vec<PathBuf> = (0..MAX_FILES + 3)
        .map(|n| {
            let path = store.save(format!("shot {n}").as_bytes()).unwrap();
            set_age(&path, second(n));
            path
        })
        .collect();

    let root = paths[0].parent().unwrap();
    assert_eq!(root.read_dir().unwrap().count(), MAX_FILES);
    assert!(paths[..3].iter().all(|path| !path.exists()));
    assert!(paths[3..].iter().all(|path| path.exists()));
    let newest = std::fs::read(&paths[MAX_FILES + 2]).unwrap();
    assert_eq!(newest, format!("shot {}", MAX_FILES + 2).as_bytes());

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(root), 0o700);
        assert_eq!(mode(&paths[MAX_FILES + 2]), 0o600);
    }
}

#[test]
fn screenshots_of_one_age_are_removed_by_name() {
    let store = PasteImages::default();
    let mut paths: Vec<PathBuf> = (0..MAX_FILES)
        .map(|_| {
            let path = store.save(PNG).unwrap();
            set_age(&path, second(1));
            path
        })
        .collect();
    paths.sort();

    store.save(PNG).unwrap();

    assert!(!paths[0].exists());
    assert!(paths[1..].iter().all(|path| path.exists()));
}

#[tokio::test]
async fn the_route_answers_a_good_png_with_the_path_it_wrote() {
    let app = Router::new()
        .route("/api/paste-image", route())
        .with_state(Arc::new(AppState::default()));
    let post = |content_type: &str, body: &[u8]| {
        let request = Request::post("/api/paste-image")
            .header("content-type", content_type)
            .body(Body::from(body.to_vec()))
            .unwrap();
        app.clone().oneshot(request)
    };

    let response = post("image/jpeg", PNG).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);

    let response = post("image/png", b"not a png").await.unwrap();
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);

    let response = post("image/png", PNG).await.unwrap();
    assert_eq!(response.status(), StatusCode::CREATED);
    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let answer: serde_json::Value = serde_json::from_slice(&body).unwrap();
    let path = answer["path"].as_str().unwrap();
    assert_eq!(std::fs::read(path).unwrap(), PNG);
}
