//! The layout's `exec` items and pushed values (docs/CUSTOMIZATION.md,
//! "Dynamic content"), run once per host process for every session it
//! serves.
//!
//! ```text
//!   layout ──exec_specs──▶ Scheduler ──one task per item──▶ Runner (argv)
//!                                                  │
//!   ui-values.json ──apply_pushed──▶ Board ◀──record┘
//!                                      │ values changed
//!                                      ▼
//!                      HostEvent::UiValues to every client
//! ```
//!
//! An item runs on its `interval`, one run at a time, killed at its
//! `timeout`, and only while at least one client is attached. A failed run
//! keeps the last value and counts in `ui-explain.json`.

use std::collections::{BTreeMap, HashMap};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;

use super::bindings::{ConfigChange, CONFIG_POLL};
use super::start::Sessions;
use super::HostEvent;
use crate::paths::{Dir, Layout};
use crate::plugins::registry::Registry;
use crate::plugins::ui::{layers_of, plugin_run, PluginRun};
use crate::ui_layout::{
    self, one_line, read_output, read_rows, ItemValue, Kind, ResolvedLayout, RunRecord, View,
    USER_PREFIX,
};

/// Seconds between runs when an item names no `interval`.
pub const DEFAULT_INTERVAL_SECS: u32 = 5;
/// Seconds a run may take when an item names no `timeout`.
pub const DEFAULT_TIMEOUT_SECS: u32 = 2;

/// One `exec` item, ready to run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExecSpec {
    pub id: String,
    pub argv: Vec<String>,
    pub cwd: PathBuf,
    /// Set for it on top of the host's: a plugin's environment.
    pub env: Vec<(String, String)>,
    /// Zero runs it once.
    pub interval: Duration,
    pub timeout: Duration,
    pub output: Output,
}

/// What a run prints: one value (an `exec` item), or the rows of a `list`
/// panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Output {
    Value,
    Rows,
}

impl Output {
    fn of(kind: Kind, view: Option<View>) -> Option<Self> {
        match (kind, view) {
            (Kind::Exec, _) => Some(Self::Value),
            (Kind::Panel, Some(View::List)) => Some(Self::Rows),
            _ => None,
        }
    }

    fn read(self, stdout: &str) -> Result<ItemValue, String> {
        match self {
            Self::Value => read_output(stdout),
            Self::Rows => read_rows(stdout),
        }
    }
}

/// Where and how an item's argv runs: a `user.` item's in the config dir, a
/// plugin's as `plugin` says (its directory and environment,
/// `crate::plugins::ui::plugin_run`); `None` runs nothing.
fn run_for(
    id: &str,
    argv: &[String],
    config_dir: &Path,
    plugin: &dyn Fn(&str, &[String]) -> Option<PluginRun>,
) -> Option<PluginRun> {
    if id.starts_with(USER_PREFIX) {
        return Some(PluginRun {
            cwd: config_dir.to_path_buf(),
            argv: argv.to_vec(),
            env: Vec::new(),
        });
    }
    plugin(id, argv)
}

/// The `exec` items and `list` panels placed in some area of `layout`, each
/// once.
pub fn exec_specs(
    layout: &ResolvedLayout,
    config_dir: &Path,
    plugin: &dyn Fn(&str, &[String]) -> Option<PluginRun>,
) -> Vec<ExecSpec> {
    let mut specs: Vec<ExecSpec> = Vec::new();
    for (_, list) in &layout.areas {
        for placed in list {
            let Some(item) = layout.items.get(&placed.id) else {
                continue;
            };
            let (Some(output), Some(argv)) =
                (Output::of(item.kind, item.def.view), item.def.exec.as_ref())
            else {
                continue;
            };
            if argv.is_empty() || specs.iter().any(|spec| spec.id == placed.id) {
                continue;
            }
            let Some(run) = run_for(&placed.id, argv, config_dir, plugin) else {
                continue;
            };
            let secs = |value: Option<u32>, default: u32| u64::from(value.unwrap_or(default));
            specs.push(ExecSpec {
                id: placed.id.clone(),
                argv: run.argv,
                cwd: run.cwd,
                env: run.env,
                interval: Duration::from_secs(secs(item.def.interval, DEFAULT_INTERVAL_SECS)),
                timeout: Duration::from_secs(secs(item.def.timeout, DEFAULT_TIMEOUT_SECS).max(1)),
                output,
            });
        }
    }
    specs
}

pub type RunFuture = Pin<Box<dyn Future<Output = Result<String, String>> + Send>>;

/// What runs an argv and hands back what it printed.
pub trait Runner: Send + Sync + 'static {
    fn run(&self, spec: &ExecSpec) -> RunFuture;
}

/// The real one: the argv as a child process, no shell, killed when the
/// run is dropped (its timeout).
pub struct ProcessRunner;

/// A relative program with a `/` (`./battery.sh`) is found in the item's
/// cwd, whatever the host's own cwd is.
fn program_path(program: &str, cwd: &Path) -> PathBuf {
    let path = Path::new(program);
    if path.is_relative() && program.contains('/') {
        cwd.join(path)
    } else {
        path.to_path_buf()
    }
}

impl Runner for ProcessRunner {
    fn run(&self, spec: &ExecSpec) -> RunFuture {
        let spec = spec.clone();
        Box::pin(async move {
            let (program, args) = spec.argv.split_first().ok_or("empty argv")?;
            let output = crate::process::async_command(program_path(program, &spec.cwd))
                .args(args)
                .current_dir(&spec.cwd)
                .envs(spec.env.iter().map(|(k, v)| (k, v)))
                .stdin(std::process::Stdio::null())
                .kill_on_drop(true)
                .output()
                .await
                .map_err(|e| format!("cannot run `{program}`: {e}"))?;
            if !output.status.success() {
                let said = one_line(&String::from_utf8_lossy(&output.stderr), 200);
                return Err(format!("{}: {said}", output.status));
            }
            Ok(String::from_utf8_lossy(&output.stdout).into_owned())
        })
    }
}

/// Where a shown value came from.
const FROM_EXEC: &str = "exec";
const FROM_PUSH: &str = "pushed";

/// Every dynamic item's value and runs.
#[derive(Default)]
pub struct Board {
    state: Mutex<BoardState>,
}

#[derive(Default)]
struct BoardState {
    runs: BTreeMap<String, RunRecord>,
    /// The pushed file as last read, so only what changed in it is applied.
    pushed: BTreeMap<String, ItemValue>,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

impl Board {
    fn lock(&self) -> std::sync::MutexGuard<'_, BoardState> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// What every item shows now.
    pub fn values(&self) -> BTreeMap<String, ItemValue> {
        self.lock()
            .runs
            .iter()
            .filter_map(|(id, run)| run.value.clone().map(|value| (id.clone(), value)))
            .collect()
    }

    pub fn runs(&self) -> BTreeMap<String, RunRecord> {
        self.lock().runs.clone()
    }

    /// Record a run of `id` that started at `started_ms`; true when what
    /// the item shows changed. A failure keeps the last value.
    pub fn record(
        &self,
        id: &str,
        started_ms: u64,
        took: Duration,
        result: Result<String, String>,
        output: Output,
    ) -> bool {
        let mut state = self.lock();
        let run = state.runs.entry(id.to_string()).or_default();
        run.runs += 1;
        run.last_run = Some(started_ms);
        run.duration_ms = Some(took.as_millis() as u64);
        match result.and_then(|stdout| output.read(&stdout)) {
            Ok(value) => {
                run.last_error = None;
                run.source = Some(FROM_EXEC.to_string());
                run.value.replace(value.clone()) != Some(value)
            }
            Err(why) => {
                run.failures += 1;
                run.last_error = Some(why);
                false
            }
        }
    }

    /// Take the pushed file as read now: a value that is new or changed
    /// there is shown, one cleared there goes. True when anything shown
    /// changed.
    pub fn apply_pushed(&self, pushed: BTreeMap<String, ItemValue>) -> bool {
        let mut state = self.lock();
        let mut changed = false;
        let before = std::mem::take(&mut state.pushed);
        for (id, value) in &pushed {
            if before.get(id) == Some(value) {
                continue;
            }
            let run = state.runs.entry(id.clone()).or_default();
            run.source = Some(FROM_PUSH.to_string());
            changed |= run.value.replace(value.clone()) != Some(value.clone());
        }
        for id in before.keys().filter(|id| !pushed.contains_key(*id)) {
            if let Some(run) = state.runs.get_mut(id) {
                if run.source.as_deref() == Some(FROM_PUSH) {
                    run.value = None;
                    run.source = None;
                    changed = true;
                }
            }
        }
        state.pushed = pushed;
        changed
    }

    /// Forget the runs of an `exec` item no longer in the layout; true when
    /// a shown value went with it.
    pub fn forget_runs(&self, live: &[ExecSpec]) -> bool {
        let mut state = self.lock();
        let mut changed = false;
        state.runs.retain(|id, run| {
            let keep =
                run.source.as_deref() != Some(FROM_EXEC) || live.iter().any(|spec| &spec.id == id);
            changed |= !keep && run.value.is_some();
            keep
        });
        changed
    }
}

/// The host's board: what a new client is greeted with.
pub fn board() -> Arc<Board> {
    static BOARD: OnceLock<Arc<Board>> = OnceLock::new();
    Arc::clone(BOARD.get_or_init(Arc::default))
}

/// Called after every run: whether what the items show changed.
pub type OnRun = Arc<dyn Fn(bool) + Send + Sync>;

/// One task per `exec` item.
pub struct Scheduler {
    board: Arc<Board>,
    runner: Arc<dyn Runner>,
    attached: watch::Receiver<bool>,
    on_run: OnRun,
    tasks: HashMap<String, (ExecSpec, JoinHandle<()>)>,
}

impl Scheduler {
    pub fn new(
        board: Arc<Board>,
        runner: Arc<dyn Runner>,
        attached: watch::Receiver<bool>,
        on_run: OnRun,
    ) -> Self {
        Self {
            board,
            runner,
            attached,
            on_run,
            tasks: HashMap::new(),
        }
    }

    /// Run `specs` from now on: an item that changed starts again, one that
    /// went stops.
    pub fn sync(&mut self, specs: Vec<ExecSpec>) {
        self.tasks.retain(|id, (spec, task)| {
            let keep = specs.iter().any(|s| &s.id == id && s == spec);
            if !keep {
                task.abort();
            }
            keep
        });
        if self.board.forget_runs(&specs) {
            (self.on_run)(true);
        }
        for spec in specs {
            if self.tasks.contains_key(&spec.id) {
                continue;
            }
            let task = tokio::spawn(run_item(
                spec.clone(),
                Arc::clone(&self.board),
                Arc::clone(&self.runner),
                self.attached.clone(),
                Arc::clone(&self.on_run),
            ));
            self.tasks.insert(spec.id.clone(), (spec, task));
        }
    }
}

impl Drop for Scheduler {
    fn drop(&mut self) {
        for (_, task) in self.tasks.values() {
            task.abort();
        }
    }
}

async fn run_item(
    spec: ExecSpec,
    board: Arc<Board>,
    runner: Arc<dyn Runner>,
    mut attached: watch::Receiver<bool>,
    on_run: OnRun,
) {
    loop {
        if attached.wait_for(|attached| *attached).await.is_err() {
            return;
        }
        let started_ms = now_ms();
        let started = tokio::time::Instant::now();
        let result = tokio::time::timeout(spec.timeout, runner.run(&spec))
            .await
            .unwrap_or_else(|_| Err(format!("timed out after {:?}", spec.timeout)));
        let changed = board.record(&spec.id, started_ms, started.elapsed(), result, spec.output);
        on_run(changed);
        if spec.interval.is_zero() {
            return;
        }
        tokio::time::sleep(spec.interval).await;
    }
}

/// Every runtime, told the values changed.
async fn push_values<S: Sessions>(sessions: &S, values: BTreeMap<String, ItemValue>) {
    for runtime in sessions.runtimes().await {
        runtime.emit(HostEvent::UiValues(Box::new(values.clone())));
    }
}

/// The layout's `exec` items as `load` reads them now, the plugins' with
/// them.
async fn current_specs() -> Vec<ExecSpec> {
    tokio::task::spawn_blocking(|| {
        let layout = Layout::current();
        let registry = Registry::load(&layout).unwrap_or_default();
        let plugin = |id: &str, argv: &[String]| match plugin_run(&layout, &registry, id, argv)? {
            Ok(run) => Some(run),
            Err(e) => {
                tracing::warn!(item = id, error = %e, "a plugin's exec item cannot run");
                None
            }
        };
        let loaded = ui_layout::load(&layout, &layers_of(&registry));
        exec_specs(&loaded.layout, layout.dir(Dir::Config), &plugin)
    })
    .await
    .unwrap_or_default()
}

async fn read_pushed() -> BTreeMap<String, ItemValue> {
    tokio::task::spawn_blocking(|| ui_layout::read_pushed(&Layout::current()))
        .await
        .unwrap_or_default()
}

/// Runs forever: the `exec` items of the layout and the pushed values,
/// pushed to every session `sessions` serves. `changes` is the config
/// watch's: a new layout or new pushed values.
pub async fn serve<S: Sessions>(
    sessions: Arc<S>,
    mut changes: mpsc::UnboundedReceiver<ConfigChange>,
) {
    let board = board();
    let (attached_tx, attached) = watch::channel(false);
    let (changed_tx, mut changed) = mpsc::unbounded_channel::<bool>();
    let on_run: OnRun = Arc::new(move |values_changed| {
        let _ = changed_tx.send(values_changed);
    });
    let mut scheduler = Scheduler::new(
        Arc::clone(&board),
        Arc::new(ProcessRunner),
        attached,
        Arc::clone(&on_run),
    );
    board.apply_pushed(read_pushed().await);
    scheduler.sync(current_specs().await);
    let mut tick = tokio::time::interval(CONFIG_POLL);
    loop {
        tokio::select! {
            _ = tick.tick() => {
                let mut any = false;
                for runtime in sessions.runtimes().await {
                    any |= runtime.has_clients();
                }
                attached_tx.send_if_modified(|was| std::mem::replace(was, any) != any);
            }
            Some(change) = changes.recv() => match change {
                // The user's own plugin is config: its `[ui]` can change.
                ConfigChange::Ui | ConfigChange::Conf => scheduler.sync(current_specs().await),
                ConfigChange::Values => on_run(board.apply_pushed(read_pushed().await)),
                ConfigChange::Css => {}
            },
            Some(values_changed) = changed.recv() => {
                let runs = board.runs();
                let _ = tokio::task::spawn_blocking(move || {
                    ui_layout::write_runs(&Layout::current(), &runs)
                })
                .await;
                if values_changed {
                    push_values(sessions.as_ref(), board.values()).await;
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "ui_exec_tests.rs"]
mod tests;
