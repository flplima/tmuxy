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
use std::time::Duration;
use tokio::time::Instant;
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

/// The first window after the allowance runs out; it doubles per failure.
const BASE_DELAY: Duration = Duration::from_secs(1);

/// The longest a peer's window lasts. Past this the delay stops growing — long
/// enough that guessing is hopeless, short enough that a real user behind the
/// same address waits it out.
const MAX_DELAY: Duration = Duration::from_secs(30);

/// How long a peer's failures are remembered after its last attempt.
const FORGET_AFTER: Duration = Duration::from_secs(600);

/// The most peers tracked at once, so the tracker cannot become the memory
/// exhaustion it exists to prevent. Past it the oldest entry is dropped.
const MAX_TRACKED_PEERS: usize = 4096;

/// What the throttle decided about one credential submission.
#[derive(Debug, PartialEq, Eq)]
enum Verdict {
    /// The password was right; the peer's failures are cleared.
    Accepted,
    /// The password was wrong and was compared.
    Wrong,
    /// The peer is inside its window: the password was not compared at all.
    /// Carries how long until the peer may try again.
    Locked(Duration),
}

/// Per peer: consecutive failures, when the last one happened, and the
/// instant before which no further guess is evaluated.
#[derive(Clone, Copy)]
struct PeerRecord {
    failures: u32,
    last: Instant,
    not_before: Instant,
}

/// Basic auth over a routable bind is the recommended VPN/mobile setup
/// (docs/SECURITY.md), and a password is the only thing between the network
/// and a shell. A wrong password past the allowance closes a window on its
/// peer: until it ends, a submission is refused with 429 without its password
/// being compared, so parallel guesses cannot all be evaluated at once.
#[derive(Default)]
pub struct AuthThrottle {
    peers: Mutex<HashMap<IpAddr, PeerRecord>>,
}

/// Bucket IPv6 addresses by `/64` network prefix so rotating interface IDs
/// within one subnet cannot evict other peers or bypass `FREE_ATTEMPTS`. An
/// IPv4-mapped address (`::ffff:a.b.c.d`, what a `::` bind reports for an
/// IPv4 client) is the IPv4 address itself, or every IPv4 client would share
/// one key.
fn throttle_key(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V4(_) => ip,
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => IpAddr::V6(Ipv6Addr::from(u128::from(v6) & (!0u128 << 64))),
        },
    }
}

impl AuthThrottle {
    pub fn new() -> Self {
        Self::default()
    }

    /// Judge one submission. The window check, the comparison (`matches`, which
    /// never awaits) and the bookkeeping happen under one lock, so concurrent
    /// guesses from a peer are decided one at a time: once a wrong one closes
    /// the window, every other is refused unevaluated.
    fn submit(&self, peer: IpAddr, now: Instant, matches: impl FnOnce() -> bool) -> Verdict {
        let peer = throttle_key(peer);
        let Ok(mut peers) = self.peers.lock() else {
            // A poisoned lock means another thread panicked holding it. The
            // password is still checked; only the throttling is lost.
            return if matches() {
                Verdict::Accepted
            } else {
                Verdict::Wrong
            };
        };
        if let Some(record) = peers.get(&peer) {
            if record.not_before > now {
                return Verdict::Locked(record.not_before - now);
            }
        }
        if matches() {
            peers.remove(&peer);
            return Verdict::Accepted;
        }
        peers.retain(|_, r| now.duration_since(r.last) < FORGET_AFTER);
        if peers.len() >= MAX_TRACKED_PEERS && !peers.contains_key(&peer) {
            if let Some(oldest) = peers.iter().min_by_key(|(_, r)| r.last).map(|(ip, _)| *ip) {
                peers.remove(&oldest);
            }
        }
        let record = peers.entry(peer).or_insert(PeerRecord {
            failures: 0,
            last: now,
            not_before: now,
        });
        record.failures = record.failures.saturating_add(1);
        record.last = now;
        record.not_before = now + delay_for_failures(record.failures);
        Verdict::Wrong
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

/// A wrong password past the allowance shuts its peer out of password checking
/// for a window (429, `Retry-After`), and every refusal is logged with the
/// address it came from. Behind a reverse proxy the peer IS the proxy, so the
/// window is then shared by everyone behind it — which is why the proxy is expected to do its own limiting, and why
/// `X-Forwarded-For` is deliberately not trusted here (anyone can send one).
///
/// A request the origin rules refuse is refused here first, before the
/// password is looked at, so it costs the peer nothing: a hostile page the
/// user has open shares the user's address, and its anonymous requests would
/// otherwise spend the user's allowance and shut their next prompt out for up
/// to [`MAX_DELAY`]. A top-level navigation is exempt, since following a link to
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
    let candidate = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(password_from_header);
    let matches = || {
        candidate
            .as_deref()
            .is_some_and(|pw| constant_time_eq(pw, state.password.as_bytes()))
    };

    // Only a credential submission is judged by the throttle: an anonymous
    // initial challenge tests no password, and counting it would let another
    // page navigate a popup here repeatedly to lock out localhost or everyone
    // sharing a reverse proxy's address.
    let verdict = if attempted_auth {
        state.throttle.submit(peer.ip(), Instant::now(), matches)
    } else if matches() {
        Verdict::Accepted
    } else {
        Verdict::Wrong
    };

    match verdict {
        Verdict::Accepted => return next.run(req).await,
        Verdict::Locked(wait) => {
            warn!(
                target: "tmuxy_server::auth",
                peer = %peer.ip(),
                path = %req.uri().path(),
                wait_ms = wait.as_millis() as u64,
                "refused a request while the peer waits out its wrong passwords"
            );
            let seconds = wait.as_secs() + u64::from(wait.subsec_nanos() > 0);
            return (
                StatusCode::TOO_MANY_REQUESTS,
                [(header::RETRY_AFTER, seconds.max(1).to_string())],
                "Too many wrong passwords; wait and try again\n",
            )
                .into_response();
        }
        Verdict::Wrong => {}
    }
    warn!(
        target: "tmuxy_server::auth",
        peer = %peer.ip(),
        path = %req.uri().path(),
        attempted_auth,
        "refused a request with no or wrong password"
    );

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
mod tests;
