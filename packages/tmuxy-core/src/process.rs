//! The one place tmuxy builds a command to run: clippy.toml bans
//! `Command::new` everywhere else, so nothing tmuxy starts can be handed an
//! AppImage's bundled libraries, variables or mount descriptor
//! (`process/appimage_env.rs`). Outside an AppImage these are plain commands.

#![allow(clippy::disallowed_methods)]

#[cfg(target_os = "linux")]
mod appimage_env;

use std::ffi::OsStr;
use std::process::Command;

#[cfg(target_os = "linux")]
pub use appimage_env::{global_env_cleanup, leave_appimage_env, leave_appimage_mount};

/// [`Command::new`] for a program outside the bundle.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    #[cfg_attr(not(target_os = "linux"), allow(unused_mut))]
    let mut command = Command::new(program);
    #[cfg(target_os = "linux")]
    {
        for (var, kept) in appimage_env::own_appimage_env_changes() {
            match kept {
                Some(kept) => command.env(var, kept),
                None => command.env_remove(var),
            };
        }
        appimage_env::close_own_appdir_fds_on_exec();
    }
    command
}

/// [`command`] as tokio's.
pub fn async_command(program: impl AsRef<OsStr>) -> tokio::process::Command {
    command(program).into()
}

/// [`command`] for a program on a pty. Given no `working_dir`, one started
/// from an AppImage starts outside the bundle.
#[cfg(feature = "native")]
pub(crate) fn pty_command(
    program: impl AsRef<OsStr>,
    working_dir: Option<&std::path::Path>,
) -> pty_process::Command {
    #[cfg_attr(not(target_os = "linux"), allow(unused_mut))]
    let mut command = pty_process::Command::new(program);
    #[cfg(target_os = "linux")]
    {
        for (var, kept) in appimage_env::own_appimage_env_changes() {
            command = match kept {
                Some(kept) => command.env(var, kept),
                None => command.env_remove(var),
            };
        }
        appimage_env::close_own_appdir_fds_on_exec();
        if working_dir.is_none() {
            if let Some(dir) = appimage_env::own_working_dir_outside_appdir() {
                command = command.current_dir(dir);
            }
        }
    }
    if let Some(dir) = working_dir {
        command = command.current_dir(dir);
    }
    command
}
