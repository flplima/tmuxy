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

/// An application segment, a table whose marker sits among the frame ones,
/// a fill byte, then a baseline frame of one grey component.
fn jpeg_sized(width: u16, height: u16) -> Vec<u8> {
    let mut jpeg = b"\xff\xd8\xff\xe0\0\x04ab\xff\xc4\0\x02\xff\xff\xc0\0\x0b\x08".to_vec();
    jpeg.extend(height.to_be_bytes());
    jpeg.extend(width.to_be_bytes());
    jpeg.extend(b"\x01\x01\x11\0\xff\xd9");
    jpeg
}

fn gif_sized(width: u16, height: u16) -> Vec<u8> {
    let mut gif = b"GIF89a".to_vec();
    gif.extend(width.to_le_bytes());
    gif.extend(height.to_le_bytes());
    gif.extend(b"\0\0\0;");
    gif
}

fn webp(chunk: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut webp = b"RIFF".to_vec();
    webp.extend((data.len() as u32 + 12).to_le_bytes());
    webp.extend(b"WEBP");
    webp.extend(chunk);
    webp.extend((data.len() as u32).to_le_bytes());
    webp.extend(data);
    webp
}

fn webp_lossy(width: u16, height: u16) -> Vec<u8> {
    let mut data = b"\x10\0\0\x9d\x01\x2a".to_vec();
    data.extend(width.to_le_bytes());
    data.extend(height.to_le_bytes());
    webp(b"VP8 ", &data)
}

fn webp_lossless(width: u32, height: u32) -> Vec<u8> {
    let mut data = vec![0x2f];
    data.extend(((width - 1) | ((height - 1) << 14)).to_le_bytes());
    webp(b"VP8L", &data)
}

fn webp_extended(width: u32, height: u32) -> Vec<u8> {
    let mut data = vec![0; 4];
    data.extend(&(width - 1).to_le_bytes()[..3]);
    data.extend(&(height - 1).to_le_bytes()[..3]);
    webp(b"VP8X", &data)
}

/// Each header kind, around the limit of forty megapixels.
/// A content type, then its images: smallest, largest, one row too large.
type Headers = (&'static str, Vec<u8>, Vec<u8>, Vec<u8>);

fn headers() -> [Headers; 6] {
    [
        (
            "image/png",
            png_sized(1, 1),
            png_sized(8000, 5000),
            png_sized(8000, 5001),
        ),
        (
            "image/jpeg",
            jpeg_sized(1, 1),
            jpeg_sized(8000, 5000),
            jpeg_sized(8000, 5001),
        ),
        (
            "image/gif",
            gif_sized(1, 1),
            gif_sized(8000, 5000),
            gif_sized(8000, 5001),
        ),
        (
            "image/webp",
            webp_lossy(1, 1),
            webp_lossy(8000, 5000),
            webp_lossy(8000, 5001),
        ),
        (
            "image/webp",
            webp_lossless(1, 1),
            webp_lossless(8000, 5000),
            webp_lossless(8000, 5001),
        ),
        (
            "image/webp",
            webp_extended(1, 1),
            webp_extended(8000, 5000),
            webp_extended(8000, 5001),
        ),
    ]
}

fn accepts(content_type: &str, body: &[u8]) -> bool {
    ImageFormat::from_content_type(content_type)
        .unwrap()
        .accepts(body)
}

#[test]
fn each_header_check_takes_its_format_up_to_forty_megapixels() {
    for (content_type, small, largest, over) in headers() {
        assert!(accepts(content_type, &small), "{content_type}");
        assert!(accepts(content_type, &largest), "{content_type}");
        assert!(!accepts(content_type, &over), "{content_type}");
    }
    assert!(!accepts("image/png", &png_sized(u32::MAX, u32::MAX)));
    assert!(!accepts("image/png", &png_sized(0, 1)));
    assert!(!accepts("image/jpeg", &jpeg_sized(1, 0)));
    assert!(!accepts("image/gif", &gif_sized(0, 1)));
    assert!(!accepts("image/webp", &webp_lossy(1, 0)));
}

#[test]
fn a_header_of_another_type_than_declared_is_refused() {
    for declared in ["image/png", "image/jpeg", "image/gif", "image/webp"] {
        for (content_type, small, ..) in headers() {
            assert_eq!(
                accepts(declared, &small),
                declared == content_type,
                "{content_type} sent as {declared}"
            );
        }
    }
    assert!(ImageFormat::from_content_type("image/svg+xml").is_none());
}

#[test]
fn a_header_cut_short_is_refused() {
    for (content_type, small, ..) in headers() {
        // The bytes a size is read from end before these do.
        let cut = match content_type {
            "image/png" => 32,
            "image/jpeg" => 20,
            "image/gif" => 12,
            _ => 24,
        };
        assert!(!accepts(content_type, &small[..cut]), "{content_type}");
        assert!(!accepts(content_type, b""), "{content_type}");
    }
    // Pixel data with no frame before it, and a segment too short to be one.
    assert!(!accepts("image/jpeg", b"\xff\xd8\xff\xda\0\x02"));
    assert!(!accepts("image/jpeg", b"\xff\xd8\xff\xe0\0\x01"));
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
            let path = store
                .save(format!("shot {n}").as_bytes(), ImageFormat::Png)
                .unwrap();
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
            let path = store.save(PNG, ImageFormat::Png).unwrap();
            set_age(&path, second(1));
            path
        })
        .collect();
    paths.sort();

    store.save(PNG, ImageFormat::Png).unwrap();

    assert!(!paths[0].exists());
    assert!(paths[1..].iter().all(|path| path.exists()));
}

#[tokio::test]
async fn the_route_answers_a_good_image_with_the_path_it_wrote() {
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

    let response = post("image/svg+xml", PNG).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);

    let response = post("image/jpeg", PNG).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);

    for (content_type, extension, image) in [
        ("image/png", "png", PNG.to_vec()),
        ("image/jpeg", "jpg", jpeg_sized(1, 1)),
        ("image/webp", "webp", webp_lossless(1, 1)),
        ("image/gif", "gif", gif_sized(1, 1)),
    ] {
        let response = post(content_type, &image).await.unwrap();
        assert_eq!(response.status(), StatusCode::CREATED, "{content_type}");
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let answer: serde_json::Value = serde_json::from_slice(&body).unwrap();
        let path = Path::new(answer["path"].as_str().unwrap());
        assert_eq!(path.extension().unwrap(), extension);
        assert_eq!(std::fs::read(path).unwrap(), image);
    }
}
