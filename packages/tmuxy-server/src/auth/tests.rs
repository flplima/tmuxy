use super::*;

fn basic(user: &str, pass: &str) -> String {
    let raw = format!("{user}:{pass}");
    format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(raw)
    )
}

/// The comparison is constant time, but nothing used to stop a peer
/// trying passwords as fast as it could open connections — and a password
/// is the only thing between a routable bind and a shell.
#[test]
fn a_person_mistyping_is_not_punished_but_a_guesser_is() {
    // The allowance is for someone at a browser prompt.
    for attempt in 1..=FREE_ATTEMPTS {
        assert_eq!(delay_for_failures(attempt), Duration::ZERO, "{attempt}");
    }
    assert_eq!(delay_for_failures(FREE_ATTEMPTS + 1), BASE_DELAY);
    assert_eq!(delay_for_failures(FREE_ATTEMPTS + 2), BASE_DELAY * 2);
    assert_eq!(delay_for_failures(FREE_ATTEMPTS + 3), BASE_DELAY * 4);
}

#[test]
fn the_delay_stops_growing_rather_than_overflowing() {
    // However many failures, the window is bounded: a real user behind
    // the same address waits it out.
    for failures in [20u32, 100, 10_000, u32::MAX] {
        assert_eq!(delay_for_failures(failures), MAX_DELAY, "{failures}");
    }
}

/// A wrong guess, as the throttle sees it; counts how often the password
/// was actually compared.
fn guess(throttle: &AuthThrottle, peer: IpAddr, now: Instant, compared: &mut u32) -> Verdict {
    throttle.submit(peer, now, || {
        *compared += 1;
        false
    })
}

fn spend_allowance(throttle: &AuthThrottle, peer: IpAddr, now: Instant) {
    for _ in 0..FREE_ATTEMPTS {
        assert_eq!(guess(throttle, peer, now, &mut 0), Verdict::Wrong);
    }
}

#[test]
fn guesses_past_the_allowance_are_refused_unevaluated_until_the_window_ends() {
    let throttle = AuthThrottle::new();
    let now = Instant::now();
    let peer: IpAddr = "203.0.113.9".parse().unwrap();
    spend_allowance(&throttle, peer, now);

    // The first guess past the allowance is evaluated and closes the window.
    let mut compared = 0;
    assert_eq!(guess(&throttle, peer, now, &mut compared), Verdict::Wrong);
    // Every parallel guess behind it is refused without a comparison...
    for _ in 0..100 {
        assert_eq!(
            guess(&throttle, peer, now, &mut compared),
            Verdict::Locked(BASE_DELAY)
        );
    }
    assert_eq!(compared, 1);

    // ...and the right password inside the window is refused too.
    assert_eq!(
        throttle.submit(peer, now, || true),
        Verdict::Locked(BASE_DELAY)
    );
    // After it, the right password passes and clears the slate.
    let after = now + BASE_DELAY;
    assert_eq!(throttle.submit(peer, after, || true), Verdict::Accepted);
    assert_eq!(guess(&throttle, peer, after, &mut 0), Verdict::Wrong);
    assert_eq!(
        guess(&throttle, peer, after, &mut 0),
        Verdict::Wrong,
        "a cleared peer has its allowance back"
    );
}

#[test]
fn a_refused_guess_does_not_extend_the_window() {
    let throttle = AuthThrottle::new();
    let now = Instant::now();
    let peer: IpAddr = "203.0.113.9".parse().unwrap();
    spend_allowance(&throttle, peer, now);
    guess(&throttle, peer, now, &mut 0);
    let almost = now + BASE_DELAY - Duration::from_millis(1);
    assert_eq!(
        guess(&throttle, peer, almost, &mut 0),
        Verdict::Locked(Duration::from_millis(1))
    );
    // At the old end the peer is evaluated again, and the window doubles.
    let mut compared = 0;
    assert_eq!(
        guess(&throttle, peer, now + BASE_DELAY, &mut compared),
        Verdict::Wrong
    );
    assert_eq!(compared, 1);
    assert_eq!(
        guess(&throttle, peer, now + BASE_DELAY, &mut 0),
        Verdict::Locked(BASE_DELAY * 2)
    );
}

#[test]
fn another_peer_is_not_in_the_window() {
    let throttle = AuthThrottle::new();
    let now = Instant::now();
    let guesser: IpAddr = "203.0.113.9".parse().unwrap();
    let bystander: IpAddr = "203.0.113.10".parse().unwrap();
    spend_allowance(&throttle, guesser, now);
    guess(&throttle, guesser, now, &mut 0);
    assert_eq!(throttle.submit(bystander, now, || true), Verdict::Accepted);
}

#[test]
fn a_peer_that_stops_trying_is_forgotten() {
    let throttle = AuthThrottle::new();
    let start = Instant::now();
    let peer: IpAddr = "203.0.113.11".parse().unwrap();
    spend_allowance(&throttle, peer, start);
    guess(&throttle, peer, start, &mut 0);
    // Coming back much later starts over, so a shared or recycled address
    // does not inherit someone else's penalty forever.
    let later = start + FORGET_AFTER + Duration::from_secs(1);
    spend_allowance(&throttle, peer, later);
    assert_eq!(guess(&throttle, peer, later, &mut 0), Verdict::Wrong);
}

#[test]
fn the_tracker_is_bounded_so_it_cannot_become_the_exhaustion_it_prevents() {
    let throttle = AuthThrottle::new();
    let now = Instant::now();
    for i in 0..(MAX_TRACKED_PEERS + 50) {
        let ip = IpAddr::from(Ipv6Addr::from((i as u128) << 64));
        guess(&throttle, ip, now, &mut 0);
    }
    let tracked = throttle.peers.lock().unwrap().len();
    assert!(
        tracked <= MAX_TRACKED_PEERS,
        "tracking {tracked} peers, over the {MAX_TRACKED_PEERS} cap"
    );
}

#[test]
fn ipv6_addresses_in_one_slash_64_share_a_single_allowance() {
    let throttle = AuthThrottle::new();
    let now = Instant::now();
    for i in 1..=FREE_ATTEMPTS {
        let rotated: IpAddr = format!("2001:db8:abcd:0012::{i:x}").parse().unwrap();
        assert_eq!(guess(&throttle, rotated, now, &mut 0), Verdict::Wrong);
    }
    let next_in_subnet: IpAddr = "2001:db8:abcd:0012:dead:beef:cafe:1".parse().unwrap();
    assert_eq!(
        guess(&throttle, next_in_subnet, now, &mut 0),
        Verdict::Wrong
    );
    assert_eq!(
        guess(&throttle, next_in_subnet, now, &mut 0),
        Verdict::Locked(BASE_DELAY)
    );

    let other_subnet: IpAddr = "2001:db8:abcd:0013::1".parse().unwrap();
    assert_eq!(
        throttle.submit(other_subnet, now, || true),
        Verdict::Accepted
    );
}

#[test]
fn ipv4_mapped_peers_are_keyed_by_their_ipv4_address() {
    let mapped: IpAddr = "::ffff:203.0.113.9".parse().unwrap();
    assert_eq!(
        throttle_key(mapped),
        "203.0.113.9".parse::<IpAddr>().unwrap()
    );

    // Two IPv4 clients on a `::` bind do not share a key.
    let throttle = AuthThrottle::new();
    let now = Instant::now();
    let guesser: IpAddr = "::ffff:203.0.113.9".parse().unwrap();
    let bystander: IpAddr = "::ffff:203.0.113.10".parse().unwrap();
    spend_allowance(&throttle, guesser, now);
    guess(&throttle, guesser, now, &mut 0);
    assert!(matches!(
        guess(&throttle, guesser, now, &mut 0),
        Verdict::Locked(_)
    ));
    assert_eq!(throttle.submit(bystander, now, || true), Verdict::Accepted);
    // The same client over plain IPv4 is the same peer.
    let plain: IpAddr = "203.0.113.9".parse().unwrap();
    assert!(matches!(
        throttle.submit(plain, now, || true),
        Verdict::Locked(_)
    ));
}

mod served {
    use super::*;
    use axum::{extract::connect_info::MockConnectInfo, routing::get, Router};
    use tower::ServiceExt;

    fn app() -> Router {
        let state = Arc::new(AuthState {
            password: "s3cret".into(),
            throttle: AuthThrottle::new(),
            policy: crate::request_guard::HostPolicy::Loopback { allowed: vec![] },
        });
        Router::new()
            .route("/", get(|| async { "in" }))
            .layer(axum::middleware::from_fn_with_state(
                state,
                require_basic_auth,
            ))
            .layer(MockConnectInfo(SocketAddr::from(([203, 0, 113, 9], 5000))))
    }

    async fn status(app: &Router, header_value: Option<String>) -> (StatusCode, Option<String>) {
        let mut req = Request::builder()
            .uri("/")
            .header(header::HOST, "localhost");
        if let Some(v) = header_value {
            req = req.header(header::AUTHORIZATION, v);
        }
        let res = app
            .clone()
            .oneshot(req.body(Body::empty()).unwrap())
            .await
            .unwrap();
        let retry = res
            .headers()
            .get(header::RETRY_AFTER)
            .map(|v| v.to_str().unwrap().to_string());
        (res.status(), retry)
    }

    #[tokio::test(start_paused = true)]
    async fn a_right_password_inside_the_window_gets_429_and_an_anonymous_request_is_still_challenged(
    ) {
        let app = app();
        for _ in 0..=FREE_ATTEMPTS {
            assert_eq!(status(&app, Some(basic("u", "nope"))).await.0, 401);
        }
        let (code, retry) = status(&app, Some(basic("u", "s3cret"))).await;
        assert_eq!(code, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(retry.as_deref(), Some("1"));
        // No Authorization is never penalised or refused for the window.
        assert_eq!(status(&app, None).await.0, StatusCode::UNAUTHORIZED);

        tokio::time::advance(BASE_DELAY).await;
        assert_eq!(
            status(&app, Some(basic("u", "s3cret"))).await.0,
            StatusCode::OK
        );
    }
}

#[test]
fn accepts_correct_password_any_username() {
    assert_eq!(
        password_from_header(&basic("anyone", "s3cret")),
        Some(b"s3cret".to_vec())
    );
    assert_eq!(
        password_from_header(&basic("", "s3cret")),
        Some(b"s3cret".to_vec())
    );
}

#[test]
fn password_may_contain_colons() {
    assert_eq!(
        password_from_header(&basic("u", "a:b:c")),
        Some(b"a:b:c".to_vec())
    );
}

#[test]
fn rejects_malformed_headers() {
    assert_eq!(password_from_header("Bearer xyz"), None);
    assert_eq!(password_from_header("Basic not-base64!!"), None);
    let no_colon = base64::engine::general_purpose::STANDARD.encode("nopass");
    assert_eq!(password_from_header(&format!("Basic {no_colon}")), None);
}

#[test]
fn constant_time_eq_matches_semantics() {
    assert!(constant_time_eq(b"abc", b"abc"));
    assert!(!constant_time_eq(b"abc", b"abd"));
    assert!(!constant_time_eq(b"abc", b"abcd"));
    assert!(!constant_time_eq(b"abcc", b"abc"));
    assert!(!constant_time_eq(b"", b"abc"));
    assert!(!constant_time_eq(b"abc", b""));
    assert!(constant_time_eq(b"", b""));
}

#[test]
fn public_pwa_asset_allowlist_is_exact_and_read_only() {
    for path in PUBLIC_PWA_PATHS {
        assert!(is_public_pwa_asset(&Method::GET, path), "GET {path}");
        assert!(is_public_pwa_asset(&Method::HEAD, path), "HEAD {path}");
        for method in [Method::POST, Method::PUT, Method::DELETE, Method::PATCH] {
            assert!(!is_public_pwa_asset(&method, path), "{method} {path}");
        }
        let name = path.strip_prefix('/').unwrap();
        assert!(is_public_pwa_asset_name(name), "{name}");
    }

    for rejected in [
        "/",
        "/index.html",
        "/sw.js",
        "/device-redirect.js",
        "/themes/default.css",
        "/custom.css",
        "/api/images/1/0",
        "/events",
        "/commands",
        "/mcp",
        "/icon-../etc/passwd",
        "/icon-%2e%2e/etc/passwd",
        "/icon-999.png",
        "/icon-192.png/extra",
        "//manifest.webmanifest",
        "/manifest.webmanifest/",
        "/apple-touch-icon.png.bak",
    ] {
        assert!(!is_public_pwa_asset(&Method::GET, rejected), "{rejected}");
    }
}

#[test]
fn every_manifest_icon_is_in_the_public_pwa_allowlist() {
    let manifest_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../tmuxy-ui/public/manifest.webmanifest");
    let raw = std::fs::read_to_string(&manifest_path).expect("read manifest.webmanifest");
    let manifest: serde_json::Value =
        serde_json::from_str(&raw).expect("parse manifest.webmanifest");
    let icons = manifest["icons"].as_array().expect("manifest icons array");
    assert!(!icons.is_empty());
    for icon in icons {
        let src = icon["src"].as_str().expect("icon src");
        assert!(
            PUBLIC_PWA_PATHS.contains(&src),
            "manifest icon {src:?} missing from PUBLIC_PWA_PATHS"
        );
    }
}
