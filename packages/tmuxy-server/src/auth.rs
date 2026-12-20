//! Every HTTP route, the embedded frontend included, is gated — except
//! `GET`/`HEAD` for the static PWA manifest and icon files in
//! [`PUBLIC_PWA_PATHS`], which browsers and mobile OSes fetch without Basic
//! credentials (such as `<link rel="manifest">` and iOS "Add to Home Screen").
//! Only the password is checked; any username is accepted, so the browser's
//! native prompt just needs the shared password. The browser caches the
//! credentials for the origin after the first `WWW-Authenticate` challenge,
//! and sends them on every later request, `EventSource` included. The desktop
//! app talks over local IPC, not HTTP, so it is unaffected.

use axum::{
    body::Body,
    extract::{ConnectInfo, State},
    http::{header, Method, Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};
use base64::Engine as _;
use std::collections::HashMap;
use std::net::{IpAddr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tracing::warn;

const REALM: &str = "tmuxy";

/// Static PWA manifest and icon paths browsers and mobile OSes fetch without
/// HTTP Basic credentials (for example `<link rel="manifest">` defaults to
/// credential-less fetches and iOS fetches the home-screen icon out of band).
/// Matched by exact path so path traversal or missing names never bypass auth.
pub const PUBLIC_PWA_PATHS: &[&str] = &[
    "/manifest.webmanifest",
    "/apple-touch-icon.png",
    "/favicon.ico",
    "/favicon.svg",
    "/icon-192.png",
    "/icon-512.png",
    "/icon-maskable-192.png",
    "/icon-maskable-512.png",
];

/// Whether `method` and `path` name one of the static PWA manifest or icon
/// files served without Basic credentials.
pub fn is_public_pwa_asset(method: &Method, path: &str) -> bool {
    matches!(*method, Method::GET | Method::HEAD) && PUBLIC_PWA_PATHS.contains(&path)
}

/// Whether a bundle filename (without a leading `/`) is a public PWA asset.
/// Used by the static file handler so a missing file returns 404 rather than
/// falling back to `index.html`.
pub fn is_public_pwa_asset_name(name: &str) -> bool {
    PUBLIC_PWA_PATHS
        .iter()
        .any(|p| p.strip_prefix('/') == Some(name))
}

/// Wrong passwords a peer may try before its next attempt is delayed.
///
/// A browser prompts, and a person mistypes; the allowance is for them. It is
/// not for the script that has the whole rockyou list.
const FREE_ATTEMPTS: u32 = 5;

/// The first delay after the allowance runs out; it doubles per failure.
const BASE_DELAY: Duration = Duration::from_secs(1);

/// The longest a refusal is held. Past this the delay stops growing — long
/// enough that guessing is hopeless, short enough that the connection is not
/// itself a resource a flood can pin.
const MAX_DELAY: Duration = Duration::from_secs(30);

/// How long a peer's failures are remembered after its last attempt.
const FORGET_AFTER: Duration = Duration::from_secs(600);

/// The most peers tracked at once, so the tracker cannot become the memory
/// exhaustion it exists to prevent. Past it the oldest entry is dropped.
const MAX_TRACKED_PEERS: usize = 4096;

/// Basic auth over a routable bind is the recommended VPN/mobile setup
/// (docs/SECURITY.md), and a password is the only thing between the network
/// and a shell: a constant-time comparison alone lets a peer try passwords as
/// fast as it can open connections.
#[derive(Default)]
pub struct AuthThrottle {
    peers: Mutex<HashMap<IpAddr, (u32, Instant)>>,
}

/// Bucket IPv6 addresses by `/64` network prefix so rotating interface IDs
/// within one subnet cannot evict other peers or bypass `FREE_ATTEMPTS`.
fn throttle_key(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V4(_) => ip,
        IpAddr::V6(v6) => IpAddr::V6(Ipv6Addr::from(u128::from(v6) & (!0u128 << 64))),
    }
}

impl AuthThrottle {
    pub fn new() -> Self {
        Self::default()
    }

    fn penalise(&self, peer: IpAddr, now: Instant) -> Duration {
        let peer = throttle_key(peer);
        let Ok(mut peers) = self.peers.lock() else {
            // A poisoned lock means another thread panicked holding it. Refuse
            // without a delay rather than propagate the panic.
            return Duration::ZERO;
        };
        peers.retain(|_, (_, last)| now.duration_since(*last) < FORGET_AFTER);
        if peers.len() >= MAX_TRACKED_PEERS && !peers.contains_key(&peer) {
            if let Some(oldest) = peers
                .iter()
                .min_by_key(|(_, (_, last))| *last)
                .map(|(ip, _)| *ip)
            {
                peers.remove(&oldest);
            }
        }
        let entry = peers.entry(peer).or_insert((0, now));
        entry.0 = entry.0.saturating_add(1);
        entry.1 = now;
        delay_for_failures(entry.0)
    }

    fn forgive(&self, peer: IpAddr) {
        let peer = throttle_key(peer);
        if let Ok(mut peers) = self.peers.lock() {
            peers.remove(&peer);
        }
    }
}

/// What the nth consecutive failure costs: nothing while a person could still
/// be mistyping, then doubling from [`BASE_DELAY`] up to [`MAX_DELAY`].
fn delay_for_failures(failures: u32) -> Duration {
    if failures <= FREE_ATTEMPTS {
        return Duration::ZERO;
    }
    let steps = failures - FREE_ATTEMPTS - 1;
    BASE_DELAY
        .checked_mul(1u32.checked_shl(steps.min(31)).unwrap_or(u32::MAX))
        .unwrap_or(MAX_DELAY)
        .min(MAX_DELAY)
}

/// Length-hiding constant-time comparison so neither the secret bytes nor
/// `expected.len()` can be recovered by timing the response.
fn constant_time_eq(candidate: &[u8], expected: &[u8]) -> bool {
    let mut diff = std::hint::black_box(candidate.len() ^ expected.len());
    if expected.is_empty() {
        return std::hint::black_box(diff) == 0;
    }
    let last = expected.len() - 1;
    for (i, &c) in candidate.iter().enumerate() {
        let e = expected[i.min(last)];
        diff |= usize::from(std::hint::black_box(c ^ e));
    }
    std::hint::black_box(diff) == 0
}

/// Splits on the FIRST colon: a user-id cannot hold one (RFC 7617), a
/// password can.
fn password_from_header(value: &str) -> Option<Vec<u8>> {
    let encoded = value.strip_prefix("Basic ")?;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded.trim())
        .ok()?;
    let colon = decoded.iter().position(|&b| b == b':')?;
    Some(decoded[colon + 1..].to_vec())
}

pub struct AuthState {
    pub password: String,
    pub throttle: AuthThrottle,
    pub policy: crate::request_guard::HostPolicy,
}

/// A wrong password costs the peer time once it has spent its allowance, and
/// every refusal is logged with the address it came from. Behind a reverse
/// proxy the peer IS the proxy, so the delay is then shared by everyone behind
/// it — which is why the proxy is expected to do its own limiting, and why
/// `X-Forwarded-For` is deliberately not trusted here (anyone can send one).
///
/// A request the origin rules refuse is refused here first, before the
/// password is looked at, so it costs the peer nothing: a hostile page the
/// user has open shares the user's address, and its anonymous requests would
/// otherwise spend the user's allowance and hold their next prompt for up to
/// [`MAX_DELAY`]. A top-level navigation is exempt, since following a link to
/// the server is the user's own doing.
pub async fn require_basic_auth(
    State(state): State<Arc<AuthState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    req: Request<Body>,
    next: Next,
) -> Response {
    if let Err(reason) = crate::request_guard::check_request(&req, &state.policy) {
        if !crate::request_guard::is_top_level_navigation(req.headers()) {
            warn!(target: "tmuxy_server::auth", path = %req.uri().path(), reason, "refused request");
            return (StatusCode::FORBIDDEN, format!("forbidden: {reason}\n")).into_response();
        }
    }

    if is_public_pwa_asset(req.method(), req.uri().path()) {
        return next.run(req).await;
    }

    let attempted_auth = req.headers().contains_key(header::AUTHORIZATION);
    let ok = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(password_from_header)
        .is_some_and(|pw| constant_time_eq(&pw, state.password.as_bytes()));

    if ok {
        state.throttle.forgive(peer.ip());
        return next.run(req).await;
    }

    // Only failed credential submissions spend the peer's allowance: an
    // anonymous initial challenge tests no password, and penalising it would
    // let another page navigate a popup here repeatedly to lock out localhost
    // or everyone sharing a reverse proxy's address.
    let delay = if attempted_auth {
        state.throttle.penalise(peer.ip(), Instant::now())
    } else {
        Duration::ZERO
    };
    warn!(
        target: "tmuxy_server::auth",
        peer = %peer.ip(),
        path = %req.uri().path(),
        attempted_auth,
        delay_ms = delay.as_millis() as u64,
        "refused a request with no or wrong password"
    );
    if !delay.is_zero() {
        tokio::time::sleep(delay).await;
    }

    (
        StatusCode::UNAUTHORIZED,
        [(
            header::WWW_AUTHENTICATE,
            format!("Basic realm=\"{REALM}\", charset=\"UTF-8\""),
        )],
        "Unauthorized\n",
    )
        .into_response()
}

#[cfg(test)]
mod tests {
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
        // However many failures, the refusal is held for a bounded time: the
        // connection it holds is a resource too.
        for failures in [20u32, 100, 10_000, u32::MAX] {
            assert_eq!(delay_for_failures(failures), MAX_DELAY, "{failures}");
        }
    }

    #[test]
    fn failures_are_counted_per_peer_and_cleared_by_success() {
        let throttle = AuthThrottle::new();
        let now = Instant::now();
        let guesser: IpAddr = "203.0.113.9".parse().unwrap();
        let bystander: IpAddr = "203.0.113.10".parse().unwrap();

        for _ in 0..FREE_ATTEMPTS {
            assert_eq!(throttle.penalise(guesser, now), Duration::ZERO);
        }
        assert_eq!(throttle.penalise(guesser, now), BASE_DELAY);

        // Someone else's first attempt is their first attempt.
        assert_eq!(throttle.penalise(bystander, now), Duration::ZERO);

        // Getting it right clears the slate: a person who finally remembers
        // their password is not left waiting on the next request.
        throttle.forgive(guesser);
        assert_eq!(throttle.penalise(guesser, now), Duration::ZERO);
    }

    #[test]
    fn a_peer_that_stops_trying_is_forgotten() {
        let throttle = AuthThrottle::new();
        let start = Instant::now();
        let peer: IpAddr = "203.0.113.11".parse().unwrap();

        for _ in 0..=FREE_ATTEMPTS {
            throttle.penalise(peer, start);
        }
        // Coming back much later starts over, so a shared or recycled address
        // does not inherit someone else's penalty forever.
        let later = start + FORGET_AFTER + Duration::from_secs(1);
        assert_eq!(throttle.penalise(peer, later), Duration::ZERO);
    }

    #[test]
    fn the_tracker_is_bounded_so_it_cannot_become_the_exhaustion_it_prevents() {
        let throttle = AuthThrottle::new();
        let now = Instant::now();
        for i in 0..(MAX_TRACKED_PEERS + 50) {
            let ip = IpAddr::from(Ipv6Addr::from((i as u128) << 64));
            throttle.penalise(ip, now);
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
            assert_eq!(throttle.penalise(rotated, now), Duration::ZERO);
        }
        let next_in_subnet: IpAddr = "2001:db8:abcd:0012:dead:beef:cafe:1".parse().unwrap();
        assert_eq!(throttle.penalise(next_in_subnet, now), BASE_DELAY);

        let other_subnet: IpAddr = "2001:db8:abcd:0013::1".parse().unwrap();
        assert_eq!(throttle.penalise(other_subnet, now), Duration::ZERO);

        throttle.forgive("2001:db8:abcd:0012::99".parse().unwrap());
        assert_eq!(throttle.penalise(next_in_subnet, now), Duration::ZERO);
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
            "/kindle-redirect.js",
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
}
