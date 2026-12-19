//! Is there a tmux tmuxy can drive?
//!
//! Checked once at startup by the desktop app and by `tmuxy server`, so a
//! missing or too-old tmux is a message a person can act on — rather than a
//! desktop app that vanishes on launch, or a web client stuck reconnecting to a
//! monitor that can never attach.

use std::fmt;

/// The oldest tmux tmuxy runs on. Control-mode flow control (`pause-after`,
/// `refresh-client -A`) and format subscriptions (`refresh-client -B`) need
/// 3.2, and 3.2a is what Ubuntu 22.04 LTS ships. The nightly
/// version matrix runs 3.2a, so the floor is a version something exercises.
pub const MIN_TMUX_VERSION: (u32, u32) = (3, 2);

const INSTALL_HINT: &str =
    "macOS: brew install tmux · Debian/Ubuntu: sudo apt install tmux · Fedora: sudo dnf install tmux";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TmuxCheckError {
    NotFound {
        binary: String,
        error: String,
    },
    Failed {
        binary: String,
        code: Option<i32>,
        stderr: String,
    },
    TooOld {
        binary: String,
        version: String,
    },
}

impl fmt::Display for TmuxCheckError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (major, minor) = MIN_TMUX_VERSION;
        match self {
            TmuxCheckError::NotFound { binary, error } => write!(
                f,
                "tmuxy needs tmux {major}.{minor} or newer, and could not find it.\n\n\
                 Install it, then start tmuxy again.\n{INSTALL_HINT}\n\n\
                 Looked for: {binary} ({error})"
            ),
            TmuxCheckError::TooOld { binary, version } => write!(
                f,
                "tmuxy needs tmux {major}.{minor} or newer; this machine has {version}.\n\n\
                 Update it, then start tmuxy again.\n{INSTALL_HINT}\n\n\
                 tmux binary: {binary}"
            ),
            TmuxCheckError::Failed {
                binary,
                code,
                stderr,
            } => write!(
                f,
                "tmux is installed but failed to run.\n\n\
                 tmux binary: {binary}\nexit code: {}\nstderr: {stderr}",
                code.map_or_else(|| "none".to_string(), |c| c.to_string())
            ),
        }
    }
}

impl std::error::Error for TmuxCheckError {}

pub use crate::tmux_compat::{
    parse_version, version_warning, warn_old_tmux_once, RECOMMENDED_TMUX_VERSION,
};

/// A build that reports no number is given the benefit of the doubt.
fn judge(binary: &str, output: &str) -> Result<String, TmuxCheckError> {
    let line = output.trim().to_string();
    match parse_version(&line) {
        Some(found) if found < MIN_TMUX_VERSION => Err(TmuxCheckError::TooOld {
            binary: binary.to_string(),
            version: line,
        }),
        _ => Ok(line),
    }
}

/// Run `tmux -V` the way tmuxy will run tmux, and return its version line.
pub fn check_tmux() -> Result<String, TmuxCheckError> {
    let binary = crate::session::tmux_bin();
    let output = crate::session::tmux_command()
        .arg("-V")
        .output()
        .map_err(|e| TmuxCheckError::NotFound {
            binary: binary.clone(),
            error: e.to_string(),
        })?;
    if !output.status.success() {
        return Err(TmuxCheckError::Failed {
            binary,
            code: output.status.code(),
            stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        });
    }
    judge(&binary, &String::from_utf8_lossy(&output.stdout))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_version_every_build_style_prints() {
        assert_eq!(parse_version("tmux 3.5a\n"), Some((3, 5)));
        assert_eq!(parse_version("tmux 3.7a"), Some((3, 7)));
        assert_eq!(parse_version("tmux 3.4"), Some((3, 4)));
        assert_eq!(parse_version("tmux next-3.6"), Some((3, 6)));
        assert_eq!(parse_version("tmux 3.3-rc"), Some((3, 3)));
        assert_eq!(parse_version("tmux 10.0"), Some((10, 0)));
        assert_eq!(parse_version("tmux master"), None);
        assert_eq!(parse_version("tmux openbsd-7.4"), None);
        assert_eq!(parse_version(""), None);
    }

    #[test]
    fn an_old_tmux_is_refused_with_the_version_it_found() {
        let err = judge("/usr/bin/tmux", "tmux 3.1c\n").unwrap_err();
        assert_eq!(
            err,
            TmuxCheckError::TooOld {
                binary: "/usr/bin/tmux".into(),
                version: "tmux 3.1c".into()
            }
        );
        let message = err.to_string();
        assert!(message.contains("3.2 or newer"), "{message}");
        assert!(message.contains("tmux 3.1c"), "{message}");
    }

    #[test]
    fn the_minimum_and_anything_newer_or_unnumbered_is_accepted() {
        assert_eq!(judge("tmux", "tmux 3.2a"), Ok("tmux 3.2a".into()));
        assert_eq!(judge("tmux", "tmux 4.0"), Ok("tmux 4.0".into()));
        assert_eq!(judge("tmux", "tmux master"), Ok("tmux master".into()));
    }

    #[test]
    fn a_missing_tmux_says_how_to_install_it() {
        let message = TmuxCheckError::NotFound {
            binary: "tmux".into(),
            error: "No such file or directory".into(),
        }
        .to_string();
        assert!(message.contains("could not find it"), "{message}");
        assert!(message.contains("brew install tmux"), "{message}");
    }

    #[test]
    fn tmux_below_3_3_warns_about_remain_on_exit_and_is_still_accepted() {
        for raw in ["tmux 3.2a\n", "tmux 3.2", "3.2a", "3.2"] {
            let warning = version_warning(raw).expect("expected warning for tmux < 3.3");
            assert!(warning.contains("remain-on-exit"), "{raw}: {warning}");
            assert!(warning.contains("3.3"), "{raw}: {warning}");
            assert!(!warning.contains("tmux tmux"), "{raw}: {warning}");
        }
        assert_eq!(judge("tmux", "tmux 3.2a"), Ok("tmux 3.2a".into()));
        assert_eq!(judge("tmux", "tmux 3.2"), Ok("tmux 3.2".into()));
    }

    #[test]
    fn tmux_3_3_or_newer_and_unnumbered_builds_produce_no_warning() {
        for raw in [
            "tmux 3.3",
            "3.3",
            "tmux 3.3a",
            "3.3a",
            "tmux 3.7a",
            "3.7a",
            "tmux next-3.8",
            "tmux 3.3-rc",
            "tmux master",
            "master",
            "tmux openbsd-7.4",
            "",
        ] {
            assert_eq!(version_warning(raw), None, "{raw}");
        }
    }

    #[test]
    fn repeat_attach_warnings_fire_only_once() {
        use std::sync::atomic::AtomicBool;
        let guard = AtomicBool::new(false);
        assert_eq!(crate::tmux_compat::warn_old_tmux_with(&guard, "3.3a"), None);
        assert_eq!(crate::tmux_compat::warn_old_tmux_with(&guard, "3.7a"), None);
        let first = crate::tmux_compat::warn_old_tmux_with(&guard, "3.2a")
            .expect("first < 3.3 attach must warn");
        assert!(first.contains("remain-on-exit"), "{first}");
        assert!(first.contains("3.3"), "{first}");
        assert_eq!(crate::tmux_compat::warn_old_tmux_with(&guard, "3.2a"), None);
        assert_eq!(crate::tmux_compat::warn_old_tmux_with(&guard, "3.2"), None);
    }
}
