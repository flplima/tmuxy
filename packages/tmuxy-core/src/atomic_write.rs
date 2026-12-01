//! Writing a persistent file so that a reader, or the next launch after a
//! crash, sees the old contents or the new, never half of either. clippy.toml
//! bans `std::fs::write` and `File::create` in this crate in its favour; the
//! owner-only variant is `private_files::replace`.

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

/// `std::fs::write`, atomically: written to a temporary file beside `path`,
/// then renamed over it. As with `std::fs::write`, a symlink at `path` is
/// written through (a user's dotfiles link stays a link) and an existing
/// file keeps its permissions; a new one gets what the umask allows.
pub fn write_atomic(path: &Path, contents: impl AsRef<[u8]>) -> io::Result<()> {
    let target = link_target(path)?;
    let permissions = match std::fs::metadata(&target) {
        Ok(existing) => Some(existing.permissions()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    via_temporary(&target, |tmp| {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(tmp)?;
        if let Some(permissions) = permissions {
            file.set_permissions(permissions)?;
        }
        file.write_all(contents.as_ref())?;
        file.sync_all()
    })
}

/// Make a file beside `path` with `fill`, then rename it over `path`. The
/// temporary name is the call's own, so two writers cannot share one, and it
/// is removed when any step fails.
pub(crate) fn via_temporary(
    path: &Path,
    fill: impl FnOnce(&Path) -> io::Result<()>,
) -> io::Result<()> {
    static CALLS: AtomicU64 = AtomicU64::new(0);
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))?
        .to_string_lossy();
    let call = CALLS.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_file_name(format!(".{name}.tmp-{}-{call}", std::process::id()));
    let written = fill(&tmp).and_then(|()| std::fs::rename(&tmp, path));
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written
}

/// The file `path` names: itself, or where its symlink leads. A link that
/// leads nowhere is an error rather than replaced by a plain file.
fn link_target(path: &Path) -> io::Result<PathBuf> {
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => std::fs::canonicalize(path),
        _ => Ok(path.to_path_buf()),
    }
}

#[cfg(all(test, unix))]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::write_atomic;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn a_rewrite_keeps_the_link_and_the_mode_and_leaves_no_temporary() {
        let dir = std::env::temp_dir().join(format!("tmuxy-atomic-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("real.conf");
        let link = dir.join("linked.conf");

        write_atomic(&file, "old").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o750)).unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        write_atomic(&link, "new").unwrap();

        assert!(std::fs::symlink_metadata(&link).unwrap().is_symlink());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        let mode = std::fs::metadata(&file).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o750);

        let dangling = dir.join("dangling.conf");
        std::os::unix::fs::symlink(dir.join("gone"), &dangling).unwrap();
        assert!(write_atomic(&dangling, "new").is_err());

        // A rename onto a directory fails after the temporary was written.
        std::fs::create_dir(dir.join("taken")).unwrap();
        assert!(write_atomic(&dir.join("taken"), "new").is_err());
        let mut left: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["dangling.conf", "linked.conf", "real.conf", "taken"]);

        std::fs::remove_dir_all(&dir).unwrap();
    }
}
