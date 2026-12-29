//! A host's keys, from the moment the strict first attempt meets one it does
//! not know to the moment it is trusted: read with `ssh-keyscan`, the one shown
//! as a fingerprint kept in a file of the window's own, checked against on the
//! confirmed attempt, and added to the user's known hosts once ssh accepts it.

use std::fs;
use std::io::Write;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::process::Stdio;

use super::write_private;

/// Where ssh sends a host name under a config, as `ssh -G` resolves it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Resolved {
    pub hostname: String,
    pub port: String,
    /// `HostKeyAlias`: the name the host's key is filed under instead.
    pub key_alias: Option<String>,
    /// A `ProxyJump` or `ProxyCommand`: the host is not reached directly.
    pub proxied: bool,
    /// `HashKnownHosts`: names are written to known hosts hashed.
    pub hash: bool,
    pub known_hosts: Vec<PathBuf>,
}

/// `ssh -G`'s output, read into what trusting a key needs.
pub fn parse_resolved(text: &str) -> Option<Resolved> {
    let value = |key: &str| {
        text.lines()
            .find_map(|l| {
                l.strip_prefix(key)?
                    .strip_prefix(' ')
                    .map(|v| v.trim().to_string())
            })
            .filter(|v| !v.is_empty() && !v.eq_ignore_ascii_case("none"))
    };
    Some(Resolved {
        hostname: value("hostname")?,
        port: value("port")?,
        key_alias: value("hostkeyalias"),
        proxied: value("proxyjump").is_some() || value("proxycommand").is_some(),
        hash: value("hashknownhosts").is_some_and(|v| v == "yes"),
        known_hosts: value("userknownhostsfile")
            .map(|v| v.split_whitespace().map(PathBuf::from).collect())
            .unwrap_or_default(),
    })
}

pub(super) fn resolve(config: &Path, host: &str) -> Option<Resolved> {
    let out = tmuxy_core::process::command("ssh")
        .args(["-G", "-F", &config.to_string_lossy(), host])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    parse_resolved(&String::from_utf8_lossy(&out.stdout))
}

impl Resolved {
    /// The name ssh looks the host's key up under: `[name]:port` off port 22.
    pub fn key_name(&self) -> String {
        let name = self.key_alias.as_deref().unwrap_or(&self.hostname);
        if self.port == "22" {
            name.to_string()
        } else {
            format!("[{name}]:{}", self.port)
        }
    }
}

/// `ssh-keyscan`'s output as known-hosts lines filed under `name`, the name
/// ssh will look the key up under, whatever name the scan was made with.
pub fn pinned_lines(scan: &str, name: &str) -> String {
    scan.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .filter_map(|l| l.split_once(char::is_whitespace))
        .map(|(_, key)| format!("{name} {}\n", key.trim()))
        .collect()
}

/// The file the key shown to the page is kept in, until it is trusted.
pub(super) fn pin_path(dir: &Path, label: &str) -> PathBuf {
    dir.join(format!("{label}.known"))
}

/// `ssh-keygen -l`'s line for one known-hosts line.
fn listing(line: &str) -> Option<String> {
    let mut keygen = tmuxy_core::process::command("ssh-keygen")
        .args(["-l", "-f", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    keygen.stdin.take()?.write_all(line.as_bytes()).ok()?;
    let out = keygen.wait_with_output().ok()?;
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Read the host's keys, keep the one ssh asked about in the window's pin
/// file, and give its fingerprint. That one alone: the scan may have been
/// answered by someone in between, who shows the host's real key and slips
/// one of their own beside it. `None`, and no file, when none could be read.
pub(super) fn scan_keys(resolved: &Resolved, pin: &Path, stderr: &str) -> Option<String> {
    let _ = fs::remove_file(pin);
    let scan = tmuxy_core::process::command("ssh-keyscan")
        .args(["-T", "5", "-p", &resolved.port, &resolved.hostname])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    let lines = pinned_lines(&String::from_utf8_lossy(&scan.stdout), &resolved.key_name());
    let listed: Vec<(String, String)> = lines
        .split_inclusive('\n')
        .filter_map(|line| Some((line.to_string(), listing(line)?)))
        .collect();
    let (line, fingerprint) = pick_key(&listed, stderr)?;
    write_private(pin, &line, 0o600).ok()?;
    Some(fingerprint)
}

/// Add the pinned key to the user's known hosts, hashed when their config
/// hashes names, so a plain `ssh` to the host trusts them too.
pub(super) fn remember_keys(pin: &Path, resolved: &Resolved) -> Result<(), String> {
    let Some(known) = resolved.known_hosts.first() else {
        return Err("no known-hosts file to add the key to".to_string());
    };
    if resolved.hash {
        let status = tmuxy_core::process::command("ssh-keygen")
            .args(["-H", "-f", &pin.to_string_lossy()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| e.to_string())?;
        let _ = fs::remove_file(pin.with_extension("known.old"));
        if !status.success() {
            return Err("ssh-keygen could not hash the key's name".to_string());
        }
    }
    let mut lines = fs::read_to_string(pin).map_err(|e| e.to_string())?;
    // A last line left open would swallow the key.
    if fs::read(known).is_ok_and(|text| text.last().is_some_and(|&b| b != b'\n')) {
        lines.insert(0, '\n');
    }
    if let Some(parent) = known.parent() {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(parent)
            .map_err(|e| e.to_string())?;
    }
    let mut file = fs::OpenOptions::new()
        .append(true)
        .create(true)
        .mode(0o600)
        .open(known)
        .map_err(|e| format!("could not open {}: {e}", known.display()))?;
    file.write_all(lines.as_bytes()).map_err(|e| e.to_string())
}

/// What the page is told when a host behind a jump cannot be checked here.
pub const PROXIED_HOST: &str = "This host is reached through a ProxyJump or ProxyCommand, so tmuxy cannot read its key itself. Connect to it once with ssh in a terminal, check its fingerprint there and accept it, then connect here again.";

/// What the page is told when the key met on connecting is not the one shown.
pub const KEY_CHANGED: &str = "The host answered with a key other than the one you confirmed, so nothing was sent to it. Someone may be between you and the host: check its fingerprint with whoever runs it before you connect again.";

/// What the page is told when it confirms a key that was never read.
pub const NOTHING_PINNED: &str = "The host's key was not read here, so there is nothing to trust: connect again to see its fingerprint.";

/// Of a host's keys, each a known-hosts line with its `ssh-keygen -l` line
/// (`256 SHA256:… host (ED25519)`), the one of the type ssh's complaint named,
/// else the first, with its fingerprint as `ED25519 SHA256:…`.
pub fn pick_key(listed: &[(String, String)], stderr: &str) -> Option<(String, String)> {
    let entries: Vec<(&str, &str, &str)> = listed
        .iter()
        .filter_map(|(line, l)| {
            let hash = l.split_whitespace().nth(1)?;
            let kind = l.trim_end().rsplit_once('(')?.1.trim_end_matches(')');
            Some((line.as_str(), kind, hash))
        })
        .collect();
    let (line, kind, hash) = entries
        .iter()
        .find(|(_, kind, _)| stderr.contains(&format!("No {kind} host key")))
        .or_else(|| entries.first())?;
    Some((line.to_string(), format!("{kind} {hash}")))
}
