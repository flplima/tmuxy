//! Calling a page's `[[methods]]` (docs/PLUGIN-API-PAGES.md).
//!
//! A method is a command the plugin declares for one of its pages. A pane
//! showing that page can be asked to run one, by name, with arguments that
//! are checked against what the manifest declares; nothing runs before they
//! are. The command runs in the plugin's folder with the plugin's
//! environment, gets the arguments as one line of JSON on stdin, and its
//! stdout is the answer. One call runs at a time per pane, so two never
//! write the pane's data file together.
//!
//! The caller reads tmux (the pane's `@tmuxy-pane-widget`, `-preview` and
//! `-preview-data` options) and passes the values in. No question is asked
//! and no token is needed: a method is a program the user accepted when the
//! plugin was installed (docs/SECURITY-WIDGETS.md).

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::invoke::{context_value, is_pane_id, plugin_command, plugin_env, Context, Trigger};
use super::manifest::{resolve_page, Method};
use super::registry::{Installed, Registry};
use super::runner;
pub use super::runner::{Ran, MAX_STDERR_BYTES, MAX_STDOUT_BYTES};
use crate::paths::Layout;

/// How long a call may take, waiting for its turn included, unless the caller
/// says otherwise.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(10);
/// The most a call's arguments take, as text.
pub const MAX_ARGS_BYTES: usize = 64 * 1024;

/// Why a call did not run, or did not finish.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallError {
    /// The pane is not a plugin's page with methods.
    NotAPage(String),
    /// The page has no method of that name.
    NoMethod { name: String, has: Vec<String> },
    /// The arguments are not what the method declares.
    BadArgs(String),
    /// It could not start, or did not finish in time.
    Failed(String),
}

impl std::fmt::Display for CallError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CallError::NotAPage(why) | CallError::BadArgs(why) | CallError::Failed(why) => {
                f.write_str(why)
            }
            CallError::NoMethod { name, has } if has.is_empty() => {
                write!(f, "this page has no method {name:?}")
            }
            CallError::NoMethod { name, has } => {
                write!(
                    f,
                    "this page has no method {name:?}; it has {}",
                    has.join(", ")
                )
            }
        }
    }
}

/// What a pane says about itself: the values of its tmux options, and where
/// it is.
#[derive(Debug, Clone, Copy)]
pub struct PaneFacts<'a> {
    pub pane: &'a str,
    /// The tmux server's socket path (`#{socket_path}`).
    pub socket: &'a str,
    /// `@tmuxy-pane-widget`.
    pub widget: &'a str,
    /// `@tmuxy-pane-preview`.
    pub preview: &'a str,
    /// `@tmuxy-pane-preview-data`, empty for none.
    pub data: &'a str,
    /// `@tmuxy-pane-preview-source`, empty for none.
    pub source: &'a str,
}

impl PaneFacts<'_> {
    /// The file a plugin's opener opened, when the pane names one: a value
    /// that is not an absolute path names none.
    pub fn source_file(&self) -> Option<&Path> {
        let source = Path::new(self.source);
        source.is_absolute().then_some(source)
    }
}

/// The methods of the page a pane shows.
#[derive(Debug)]
pub struct PageMethods<'r> {
    pub plugin: &'r Installed,
    pub page: String,
    pub methods: Vec<&'r Method>,
}

/// The plugin and methods of the page `facts` names: the pane must show a
/// preview, whose file, links resolved, is a method's page of an installed
/// plugin, links resolved. The pane is a pane id (`%3`): it names the call's
/// lock file.
pub fn page_of<'r>(
    registry: &'r Registry,
    facts: &PaneFacts<'_>,
) -> Result<PageMethods<'r>, CallError> {
    if !is_pane_id(facts.pane) {
        return Err(CallError::NotAPage(format!(
            "{:?} is not a pane id",
            facts.pane
        )));
    }
    if facts.widget != "preview" || facts.preview.is_empty() {
        return Err(CallError::NotAPage(format!(
            "{} is not showing a page",
            facts.pane
        )));
    }
    let shown = Path::new(facts.preview).canonicalize().map_err(|e| {
        CallError::NotAPage(format!("the page {} is not there ({e})", facts.preview))
    })?;
    for plugin in registry.plugins.iter().filter(|p| p.manifest.runs_here()) {
        let here: Vec<&Method> = plugin
            .manifest
            .methods_here()
            .filter(|m| resolve_page(&plugin.root, &m.page).is_ok_and(|real| real == shown))
            .collect();
        if let Some(first) = here.first() {
            return Ok(PageMethods {
                plugin,
                page: first.page.clone(),
                methods: here,
            });
        }
    }
    Err(CallError::NotAPage(format!(
        "{} shows {}, which no installed plugin declares methods for",
        facts.pane, facts.preview
    )))
}

/// The arguments of a call, checked against `method`, as the one line of JSON
/// its command reads on stdin.
pub fn check_args(method: &Method, text: &str) -> Result<String, CallError> {
    let bad = |why: String| Err(CallError::BadArgs(why));
    if text.len() > MAX_ARGS_BYTES {
        return bad(format!(
            "the arguments are {} bytes; the limit is {MAX_ARGS_BYTES}",
            text.len()
        ));
    }
    let value: serde_json::Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(e) => return bad(format!("the arguments are not JSON: {e}")),
    };
    let serde_json::Value::Object(given) = value else {
        return bad("the arguments are one JSON object, like {\"name\": \"x\"}".into());
    };
    for arg in &method.args {
        match given.get(&arg.name) {
            None if arg.optional => {}
            None => {
                return bad(format!(
                    "missing argument {} ({})",
                    arg.name,
                    arg.describe()
                ))
            }
            Some(value) if !arg.kind.accepts(value) => {
                return bad(format!(
                    "argument {} is not a {}: {value}",
                    arg.name,
                    arg.kind.as_str()
                ))
            }
            Some(_) => {}
        }
    }
    if let Some(extra) = given
        .keys()
        .find(|key| !method.args.iter().any(|a| &a.name == *key))
    {
        let takes = if method.args.is_empty() {
            "takes none".to_string()
        } else {
            format!("takes {}", method.signature())
        };
        return bad(format!("unknown argument {extra}; {} {takes}", method.name));
    }
    Ok(serde_json::Value::Object(given).to_string())
}

/// What a call asks for.
#[derive(Debug, Clone, Copy)]
pub struct Call<'a> {
    pub facts: PaneFacts<'a>,
    pub method: &'a str,
    /// The arguments, as the caller's text.
    pub args: &'a str,
    pub timeout: Duration,
}

/// Run one call: the pane's page and the method are looked up and the
/// arguments checked, and only then the pane's lock is taken (waiting inside
/// the call's own deadline) and the command run.
pub fn call(dirs: &Layout, registry: &Registry, call: &Call<'_>) -> Result<Ran, CallError> {
    let page = page_of(registry, &call.facts)?;
    let method = page
        .methods
        .iter()
        .find(|m| m.name == call.method)
        .ok_or_else(|| CallError::NoMethod {
            name: call.method.to_string(),
            has: page.methods.iter().map(|m| m.name.clone()).collect(),
        })?;
    let stdin = check_args(method, call.args)?;
    let deadline = Instant::now() + call.timeout;
    let name = &page.plugin.name;
    let label = format!("{name}:{} in {}", method.name, call.facts.pane);
    let _lock = lock(dirs, &call.facts, deadline, call.timeout)?;
    super::log::append(dirs, name, &format!("method {label}"));
    let target = Target {
        plugin: page.plugin,
        method,
        page: &page.page,
    };
    let result = run(dirs, &target, call, &stdin, deadline);
    let line = match &result {
        Ok(ran) => format!("method {label} exited with status {}", ran.status),
        Err(e) => format!("method {label} failed: {e}"),
    };
    super::log::append(dirs, name, &line);
    result
}

/// The pane's call lock, held until the returned file drops.
fn lock(
    dirs: &Layout,
    facts: &PaneFacts<'_>,
    deadline: Instant,
    timeout: Duration,
) -> Result<std::fs::File, CallError> {
    let path: PathBuf = dirs.pane_call_lock(facts.socket, facts.pane);
    let fail = |what: &str, e: std::io::Error| {
        CallError::Failed(format!("{what} {}: {e}", path.display()))
    };
    if let Some(parent) = path.parent() {
        super::private_dir(parent).map_err(|e| CallError::Failed(e.to_string()))?;
    }
    let file = crate::private_files::open_append(&path).map_err(|e| fail("opening", e))?;
    loop {
        if try_lock(&file).map_err(|e| fail("locking", e))? {
            return Ok(file);
        }
        if Instant::now() >= deadline {
            return Err(CallError::Failed(format!(
                "timed out after {}s waiting for another call on {}",
                timeout.as_secs_f32(),
                facts.pane
            )));
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[cfg(unix)]
fn try_lock(file: &std::fs::File) -> std::io::Result<bool> {
    use std::os::unix::io::AsRawFd;
    // SAFETY: flock(2) on a descriptor this `File` owns for the whole call.
    let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) };
    if rc == 0 {
        return Ok(true);
    }
    let e = std::io::Error::last_os_error();
    if e.kind() == std::io::ErrorKind::WouldBlock {
        Ok(false)
    } else {
        Err(e)
    }
}

#[cfg(not(unix))]
fn try_lock(_file: &std::fs::File) -> std::io::Result<bool> {
    Ok(true)
}

/// What a call runs.
struct Target<'a> {
    plugin: &'a Installed,
    method: &'a Method,
    page: &'a str,
}

fn run(
    dirs: &Layout,
    target: &Target<'_>,
    call: &Call<'_>,
    stdin: &str,
    deadline: Instant,
) -> Result<Ran, CallError> {
    let Target {
        plugin,
        method,
        page,
    } = *target;
    let (facts, timeout) = (&call.facts, call.timeout);
    let fail = |e: &dyn std::fmt::Display| CallError::Failed(e.to_string());
    let mut context = context_value(
        dirs,
        plugin,
        Context {
            action: None,
            trigger: Trigger::Method,
            pane: facts.pane,
            info: None,
            selection_file: None,
            link: None,
        },
    )
    .map_err(|e| fail(&e))?;
    context["method"] = method.name.clone().into();
    context["page"] = page.into();
    let mut cmd = plugin_command(plugin, &method.command).map_err(|e| fail(&e))?;
    cmd.envs(plugin_env(dirs, plugin, facts.pane, context.to_string()).map_err(|e| fail(&e))?);
    if facts.data.is_empty() {
        cmd.env_remove("TMUXY_PAGE_DATA");
    } else {
        cmd.env("TMUXY_PAGE_DATA", facts.data);
    }
    match facts.source_file() {
        Some(source) => cmd.env("TMUXY_PAGE_SOURCE", source),
        None => cmd.env_remove("TMUXY_PAGE_SOURCE"),
    };
    runner::run(cmd, Some(stdin), deadline, timeout).map_err(CallError::Failed)
}
