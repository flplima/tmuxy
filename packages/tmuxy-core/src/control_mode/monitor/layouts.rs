//! The layouts plugins add, read again whenever the plugins change.
//!
//! `@tmuxy-plugins-rev` moves with everything the inventory says, a layout
//! module's bytes included (`plugins::inventory`), and rides every
//! `list-panes` row, so an install, an update or a config reload reaches a
//! running monitor by itself. Reading and compiling the modules happens off
//! the loop.

use tokio::task::JoinHandle;

use crate::layout::Layouts;

#[derive(Default)]
pub(super) struct LayoutLoader {
    /// The revision last read, or being read.
    rev: Option<String>,
    loading: Option<JoinHandle<Layouts>>,
}

impl LayoutLoader {
    /// Read the layouts again when `rev` is not the one they were read at. A
    /// read under way is let go of: it may have seen the plugins before.
    pub(super) fn follow(&mut self, rev: Option<&str>) {
        // The plugins of a server over SSH are that machine's.
        if rev.is_none() || rev == self.rev.as_deref() || crate::session::ssh_target().is_some() {
            return;
        }
        self.rev = rev.map(str::to_string);
        self.loading = Some(tokio::task::spawn_blocking(|| {
            let dirs = crate::paths::Layout::current();
            match crate::plugins::registry::Registry::load(&dirs) {
                Ok(registry) => crate::plugins::layouts::load(&dirs, &registry),
                Err(e) => {
                    tracing::warn!(error = %e, "the plugins' layouts are not read");
                    Layouts::default()
                }
            }
        }));
    }

    pub(super) fn is_loading(&self) -> bool {
        self.loading.is_some()
    }

    /// The layouts, once read. Dropped before that, it can be asked again.
    pub(super) async fn loaded(&mut self) -> Option<Layouts> {
        let read = self.loading.as_mut()?.await;
        self.loading = None;
        read.map_err(|e| tracing::warn!(error = %e, "reading the plugins' layouts failed"))
            .ok()
    }
}
