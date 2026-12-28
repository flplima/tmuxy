//! What the tmux server in use can do, from the version it reports.
//!
//! The version is read from the server itself, over the monitor's own
//! control-mode connection (`#{version}`, `Markers::version_read_command`), so
//! a server reached over SSH is judged by its own tmux, not by the `tmux` on
//! this machine. Until it has answered, every workaround stays on: a version
//! not known yet is treated as the oldest supported one.

use std::sync::atomic::{AtomicBool, Ordering};

/// The oldest tmux without the `remain-on-exit` server crash in pane groups.
pub const RECOMMENDED_TMUX_VERSION: (u32, u32) = (3, 3);

/// The `(major, minor)` a `tmux -V` line reports: `tmux 3.5a` → `(3, 5)`,
/// `tmux next-3.6` → `(3, 6)`. `None` for a build that names no number
/// (`tmux master`, `tmux openbsd-7.4`).
pub fn parse_version(output: &str) -> Option<(u32, u32)> {
    let version = output.trim().strip_prefix("tmux ")?;
    let version = version.strip_prefix("next-").unwrap_or(version);
    let (major, rest) = version.split_once('.')?;
    let minor: String = rest.chars().take_while(char::is_ascii_digit).collect();
    Some((major.parse().ok()?, minor.parse().ok()?))
}

/// Warning text when `version` (`tmux 3.2a` or `3.2a`) is older than
/// [`RECOMMENDED_TMUX_VERSION`]; `None` for 3.3+ or an unnumbered/unknown build.
pub fn version_warning(version: &str) -> Option<String> {
    let trimmed = version.trim();
    let parsed = parse_version(trimmed).or_else(|| parse_version(&format!("tmux {trimmed}")))?;
    if parsed >= RECOMMENDED_TMUX_VERSION {
        return None;
    }
    let (major, minor) = RECOMMENDED_TMUX_VERSION;
    let label = trimmed.strip_prefix("tmux ").unwrap_or(trimmed);
    Some(format!(
        "tmux {label} is older than {major}.{minor}: exiting a pane-group member under remain-on-exit can crash the tmux server; upgrade to tmux {major}.{minor} or newer"
    ))
}

static WARNED_OLD_TMUX: AtomicBool = AtomicBool::new(false);

pub(crate) fn warn_old_tmux_with(guard: &AtomicBool, version: &str) -> Option<String> {
    let warning = version_warning(version)?;
    if guard.swap(true, Ordering::Relaxed) {
        return None;
    }
    tracing::warn!(version = %version.trim(), "{warning}");
    Some(warning)
}

/// Log a warning once per process when `version` is older than
/// [`RECOMMENDED_TMUX_VERSION`]. Returns the warning text the first time
/// it fires, and `None` for 3.3+, unnumbered builds, or repeat calls.
pub fn warn_old_tmux_once(version: &str) -> Option<String> {
    warn_old_tmux_with(&WARNED_OLD_TMUX, version)
}

/// The version a server reported, as far as it can be compared.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Version {
    /// Not asked yet, or the answer never came.
    #[default]
    Unknown,
    /// `3.5a` → `(3, 5)`; `next-3.8` and `3.8-rc` read as their number.
    Numbered(u32, u32),
    /// A build of tmux's own development branch (`master`): as new as any
    /// released version. A distribution's own tag (`openbsd-7.4`) says
    /// nothing of the tmux behind it, so it stays `Unknown`.
    Unnumbered,
}

/// The behaviour of one tmux server that depends on its version. Each
/// capability is a method named for what it lets tmuxy rely on, with the
/// version it arrived in; `docs/TMUX-VERSION-BUGS.md` lists them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TmuxCaps {
    version: Version,
}

impl TmuxCaps {
    /// From what `#{version}` expands to: `3.5a`, `next-3.8`, `3.8-rc`,
    /// `master`. An empty answer, or one with no number that is not
    /// `master`, is no answer.
    pub fn from_version(version: &str) -> Self {
        let version = version.trim();
        let version = match parse_version(&format!("tmux {version}")) {
            Some((major, minor)) => Version::Numbered(major, minor),
            None if version == "master" => Version::Unnumbered,
            None => Version::Unknown,
        };
        Self { version }
    }

    /// The server is `major.minor` or newer; `false` while its version is
    /// not known.
    pub fn at_least(self, major: u32, minor: u32) -> bool {
        match self.version {
            Version::Unknown => false,
            Version::Numbered(a, b) => (a, b) >= (major, minor),
            Version::Unnumbered => true,
        }
    }

    /// tmux answers `CSI 14 t` and `CSI 16 t` itself (3.4), with its own
    /// pixel size, so tmuxy must not answer them too. A version not known
    /// is taken to answer: two answers to one query are worse than none.
    pub fn answers_pixel_size_queries(self) -> bool {
        self.version == Version::Unknown || self.at_least(3, 4)
    }

    /// A `display-message` reaches a control client as `%message` (3.4). A
    /// version not known is taken to send it: two cards for one message are
    /// worse than none, and what is worth keeping is logged as well.
    pub fn sends_messages(self) -> bool {
        self.version == Version::Unknown || self.at_least(3, 4)
    }

    /// `swap-pane` is followed by a `%layout-change` (3.3; 3.2 sends none).
    pub fn announces_pane_swaps(self) -> bool {
        self.at_least(3, 3)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_version_is_read_as_tmux_reports_it() {
        let caps = TmuxCaps::from_version;
        assert!(caps("3.2a").at_least(3, 2));
        assert!(!caps("3.2a").at_least(3, 3));
        assert!(caps("3.5a").at_least(3, 3));
        assert!(caps("next-3.8").at_least(3, 8));
        assert!(caps("3.8-rc").at_least(3, 8));
        assert!(!caps("3.7a").at_least(3, 8));
        assert!(caps("10.0").at_least(3, 8));
    }

    /// Not asked, an empty answer, or a distribution's tag: the oldest
    /// behaviour, every workaround on. tmux's development branch: the newest.
    #[test]
    fn an_unknown_version_keeps_every_workaround_and_master_needs_none() {
        for unknown in ["", "  ", "openbsd-7.4"].map(TmuxCaps::from_version) {
            assert!(!unknown.at_least(3, 2));
            assert!(!unknown.announces_pane_swaps());
        }
        assert!(!TmuxCaps::default().at_least(3, 2));
        assert!(TmuxCaps::from_version("master").at_least(3, 8));
    }

    #[test]
    fn pane_swaps_are_announced_from_3_3() {
        assert!(!TmuxCaps::from_version("3.2a").announces_pane_swaps());
        assert!(TmuxCaps::from_version("3.3a").announces_pane_swaps());
        assert!(TmuxCaps::from_version("3.6a").announces_pane_swaps());
    }
}
