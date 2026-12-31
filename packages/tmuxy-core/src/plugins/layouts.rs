//! `[[layouts]]`: WebAssembly modules that keep a tab's panes in shape
//! (docs/PLUGIN-API-LAYOUTS.md). Unlike a plugin's commands, a module can
//! reach nothing: it has no imports, and each question is asked of a fresh
//! instance with a budget of instructions and memory. What it answers is
//! checked before tmux sees it, and the first bad answer turns the layout
//! off until the plugins are read again, the tab left as tmux has it. Only a
//! window too small for its panes is let off: no answer may be right there.

use std::collections::VecDeque;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use tmuxy_layout::{Answer, Cells, Drawing, Motion, Request, Settings};
use wasmi::{Config, Engine, Linker, Module, Store, StoreLimits, StoreLimitsBuilder};

use super::registry::Registry;
use crate::layout::{parse, Arrangement, Layouts, Node};
use crate::paths::Layout as Dirs;

/// A module larger than this is refused.
pub const MAX_MODULE_BYTES: u64 = 1024 * 1024;
/// The memory one question may use.
pub const MAX_MEMORY_BYTES: usize = 16 * 1024 * 1024;
/// The instructions one question may take, more or less: a bound in work
/// done, so a slow machine refuses no layout a fast one takes.
pub const MAX_FUEL: u64 = 20_000_000;
/// The longest answer read back.
pub const MAX_ANSWER_BYTES: usize = 64 * 1024;
/// The most lines a layout may make a window taller by: tmux's own limit on a
/// window's height.
pub const MAX_EXTRA_ROWS: u32 = 10_000;
/// The furthest a pane stands in from its box, in pixels.
pub const MAX_INSET_PX: f64 = 200.0;
/// The longest a pane takes to its next place.
pub const MAX_MOTION_MS: u32 = 1000;
/// The most places panes can be dropped at.
pub const MAX_SLOTS: usize = 256;

/// Questions whose answers are kept: a layout is asked the same few again
/// at every resize, focus and list.
const REMEMBERED: usize = 32;

/// A module, compiled, its limits and exports checked.
#[derive(Debug)]
pub struct LayoutModule {
    engine: Engine,
    module: Module,
}

impl LayoutModule {
    /// Why it is not a layout module, in one line, otherwise.
    pub fn load(path: &Path) -> Result<LayoutModule, String> {
        let size = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
        if size > MAX_MODULE_BYTES {
            return Err(format!(
                "it is {size} bytes; a layout module has at most {MAX_MODULE_BYTES}"
            ));
        }
        Self::new(&std::fs::read(path).map_err(|e| e.to_string())?)
    }

    pub fn new(wasm: &[u8]) -> Result<LayoutModule, String> {
        let mut config = Config::default();
        config.consume_fuel(true).allow_start_fn(false);
        let engine = Engine::new(&config);
        let module = Module::new(&engine, wasm).map_err(|e| one_line(&e))?;
        if let Some(import) = module.imports().next() {
            return Err(format!(
                "it imports {}.{}: a layout module imports nothing",
                import.module(),
                import.name()
            ));
        }
        let loaded = LayoutModule { engine, module };
        loaded.instance()?;
        Ok(loaded)
    }

    fn instance(&self) -> Result<Instance, String> {
        let limits = StoreLimitsBuilder::new()
            .memory_size(MAX_MEMORY_BYTES)
            .memories(1)
            .tables(1)
            .table_elements(10_000)
            .build();
        let mut store = Store::new(&self.engine, limits);
        store.limiter(|limits| limits);
        store.set_fuel(MAX_FUEL).map_err(|e| one_line(&e))?;
        let instance = Linker::new(&self.engine)
            .instantiate_and_start(&mut store, &self.module)
            .map_err(|e| one_line(&e))?;
        let missing = |what: &str| format!("it does not export {what}");
        Ok(Instance {
            memory: instance
                .get_memory(&store, "memory")
                .ok_or_else(|| missing("its memory"))?,
            alloc: instance
                .get_typed_func(&store, "tmuxy_alloc")
                .map_err(|_| missing("tmuxy_alloc(i32) -> i32"))?,
            layout: instance
                .get_typed_func(&store, "tmuxy_layout")
                .map_err(|_| missing("tmuxy_layout(i32, i32) -> i64"))?,
            store,
        })
    }

    /// The module's own answer, not yet checked.
    pub fn ask(&self, request: &Request) -> Result<Answer, String> {
        let request = serde_json::to_vec(request).map_err(|e| e.to_string())?;
        let mut it = self.instance()?;
        let len = u32::try_from(request.len()).map_err(|e| e.to_string())?;
        let at = it
            .alloc
            .call(&mut it.store, len)
            .map_err(|e| one_line(&e))?;
        it.memory
            .write(&mut it.store, at as usize, &request)
            .map_err(|e| one_line(&e))?;
        let answer = it
            .layout
            .call(&mut it.store, (at, len))
            .map_err(|e| one_line(&e))?;
        let (at, len) = ((answer >> 32) as usize, (answer & 0xffff_ffff) as usize);
        if len > MAX_ANSWER_BYTES {
            return Err(format!("its answer is {len} bytes long"));
        }
        let mut bytes = vec![0; len];
        it.memory
            .read(&it.store, at, &mut bytes)
            .map_err(|e| one_line(&e))?;
        serde_json::from_slice(&bytes).map_err(|e| format!("its answer is not one: {e}"))
    }
}

struct Instance {
    store: Store<StoreLimits>,
    memory: wasmi::Memory,
    alloc: wasmi::TypedFunc<u32, u32>,
    layout: wasmi::TypedFunc<(u32, u32), u64>,
}

fn one_line(e: &impl std::fmt::Display) -> String {
    e.to_string().lines().next().unwrap_or_default().to_string()
}

/// Told why, once, when a layout is turned off.
type OnFailure = Box<dyn Fn(&str) + Send + Sync>;

/// A plugin's layout as the monitor asks it: checked, remembered, and off
/// after the first answer that is not one.
pub struct PluginLayout {
    module: LayoutModule,
    /// Its plugin's, as they were when it was loaded: a change loads it again.
    settings: Settings,
    remembered: Mutex<VecDeque<(Request, Answer)>>,
    off: AtomicBool,
    on_failure: OnFailure,
}

impl std::fmt::Debug for PluginLayout {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PluginLayout")
            .field("off", &self.off)
            .finish_non_exhaustive()
    }
}

impl PluginLayout {
    pub fn new(module: LayoutModule, settings: Settings, on_failure: OnFailure) -> Self {
        PluginLayout {
            module,
            settings,
            remembered: Mutex::default(),
            off: AtomicBool::new(false),
            on_failure,
        }
    }

    fn ask(&self, request: Request) -> Answer {
        if self.off.load(Ordering::Relaxed) {
            return Answer::default();
        }
        let known = |kept: &VecDeque<(Request, Answer)>| {
            let found = kept.iter().find(|(asked, _)| *asked == request);
            found.map(|(_, answer)| answer.clone())
        };
        if let Some(answer) = known(
            &self
                .remembered
                .lock()
                .unwrap_or_else(PoisonError::into_inner),
        ) {
            return answer;
        }
        match self
            .module
            .ask(&request)
            .and_then(|answer| self.checked(&request, answer))
        {
            Ok(answer) => {
                let mut kept = self
                    .remembered
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner);
                kept.truncate(REMEMBERED - 1);
                kept.push_front((request, answer.clone()));
                answer
            }
            // No layout may exist that fits: the tab stays as tmux has it.
            Err(_) if crowded(&request) => Answer::default(),
            Err(why) => {
                if !self.off.swap(true, Ordering::Relaxed) {
                    (self.on_failure)(&why);
                }
                Answer::default()
            }
        }
    }

    fn extra(&self, layout: &str, active: u32, screen: Option<u32>) -> u32 {
        self.ask(Request::ExtraRows {
            layout: layout.to_string(),
            active,
            screen,
        })
        .rows
        .unwrap_or_default()
    }

    fn checked(&self, request: &Request, answer: Answer) -> Result<Answer, String> {
        if answer.rows.is_some_and(|rows| rows > MAX_EXTRA_ROWS) {
            return Err(format!(
                "it asked for more than {MAX_EXTRA_ROWS} rows past the screen's"
            ));
        }
        if let (Some(drawing), Request::Draw { layout, .. }) = (&answer.drawing, request) {
            drawable(layout, drawing)?;
        }
        let Some(answered) = &answer.layout else {
            return Ok(answer);
        };
        let (asked, size) = match request {
            Request::Arrange { layout, size, .. } => (layout, *size),
            Request::Undo { layout } | Request::Land { layout, .. } => (layout, None),
            Request::ExtraRows { .. } | Request::Draw { .. } => return Ok(answer),
        };
        same_panes_in_the_box(asked, answered, size)?;
        if let Request::Arrange { active, .. } = request {
            let again = self.module.ask(&Request::Arrange {
                layout: answered.clone(),
                active: *active,
                size: None,
            })?;
            if again.layout.is_some() {
                return Err(format!(
                    "it does not settle: asked to arrange its own answer {answered:?}, it gave another"
                ));
            }
        }
        Ok(answer)
    }
}

/// Whether a window is asked about at a size that cannot hold its panes in
/// one column and in one row, a cell each and a border between: a phone, or a
/// browser made short. A bad answer there says nothing about the module.
fn crowded(request: &Request) -> bool {
    let Request::Arrange {
        layout,
        size: Some((cols, rows)),
        ..
    } = request
    else {
        return false;
    };
    let panes = parse(layout).map_or(0, |now| now.panes().len());
    (*cols.min(rows) as usize) < (2 * panes).saturating_sub(1)
}

/// Whether tmux can take `answered` for a window that is `asked` now: every
/// pane once, in cells that fill the window's box.
fn same_panes_in_the_box(
    asked: &str,
    answered: &str,
    size: Option<(u32, u32)>,
) -> Result<(), String> {
    let not = |why: &str| format!("it answered {answered:?}, {why}");
    let now = parse(asked).ok_or("tmux's layout does not parse")?;
    let then = tmuxy_layout::parse(answered).ok_or_else(|| not("which is not a layout"))?;
    let sorted = |node: &Node| {
        let mut panes = node.panes();
        panes.sort_unstable();
        panes
    };
    if sorted(&now) != sorted(&then) {
        return Err(not("which does not hold the window's panes, each once"));
    }
    let (cols, rows) = size.unwrap_or((now.w(), now.h()));
    if (then.w(), then.h(), then.at()) != (cols, rows, (0, 0)) || !then.is_sound() {
        return Err(not(&format!(
            "whose cells do not fill the {cols}x{rows} window"
        )));
    }
    Ok(())
}

/// Whether the app can draw `drawing` for a window that is `layout`: it
/// names the window's own panes, in numbers that keep them on the grid.
fn drawable(layout: &str, drawing: &Drawing) -> Result<(), String> {
    let window = parse(layout).ok_or("tmux's layout does not parse")?;
    let panes = window.panes();
    let (cols, rows) = (f64::from(window.w()), f64::from(window.h()));
    let on_grid = |x: f64, y: f64| (0.0..=cols).contains(&x) && (0.0..=rows).contains(&y);
    let fits = |c: &Cells| {
        on_grid(c.x, c.y)
            && c.width >= 0.0
            && c.height >= 0.0
            && on_grid(c.x + c.width, c.y + c.height)
    };
    let inset = |px: f64| (0.0..=MAX_INSET_PX).contains(&px);
    for (pane, look) in &drawing.looks {
        let good = look.at.is_none_or(|at| on_grid(at.x, at.y))
            && look.cells.as_ref().is_none_or(fits)
            && look.inset.is_none_or(|i| inset(i.left) && inset(i.right))
            && look.opacity.is_none_or(|o| (0.0..=1.0).contains(&o));
        if !good {
            return Err(format!("it draws pane {pane} off the {cols}x{rows} grid"));
        }
    }
    if let Some(Motion { ms, curve }) = drawing.motion {
        let [x1, y1, x2, y2] = curve;
        let unit = |x: f64| (0.0..=1.0).contains(&x);
        let near = |y: f64| (-2.0..=3.0).contains(&y);
        if ms > MAX_MOTION_MS || !unit(x1) || !unit(x2) || !near(y1) || !near(y2) {
            return Err(format!("its motion is not one: {ms} ms, {curve:?}"));
        }
    }
    if drawing.slots.len() > MAX_SLOTS || drawing.drags.len() > panes.len() {
        return Err(format!(
            "it has {} slots and {} drags; {MAX_SLOTS} and one a pane is the most",
            drawing.slots.len(),
            drawing.drags.len()
        ));
    }
    if let Some(slot) = drawing
        .slots
        .iter()
        .find(|s| !fits(&s.over) || s.along.is_empty())
    {
        return Err(format!("its slot {} is not on the grid", slot.place));
    }
    let named = (drawing.looks.keys())
        .chain(drawing.drags.iter().flat_map(|d| &d.panes))
        .chain(drawing.slots.iter().flat_map(|s| &s.along));
    match named.into_iter().find(|pane| !panes.contains(pane)) {
        Some(pane) => Err(format!(
            "it draws pane {pane}, which the window does not have"
        )),
        None => Ok(()),
    }
}

impl Arrangement for PluginLayout {
    fn extra_rows(&self, layout: &str, active: u32) -> u32 {
        self.extra(layout, active, None)
    }

    fn extra_rows_on(&self, layout: &str, active: u32, screen: u32) -> u32 {
        self.extra(layout, active, Some(screen))
    }

    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<String> {
        let layout = layout.to_string();
        self.ask(Request::Arrange {
            layout,
            active,
            size,
        })
        .layout
    }

    fn undo(&self, layout: &str) -> Option<String> {
        let layout = layout.to_string();
        self.ask(Request::Undo { layout }).layout
    }

    fn draw(&self, layout: &str, active: u32) -> Option<Drawing> {
        let layout = layout.to_string();
        let settings = self.settings.clone();
        self.ask(Request::Draw {
            layout,
            active,
            settings,
        })
        .drawing
    }

    fn land(&self, layout: &str, active: u32, pane: u32, place: usize) -> Option<String> {
        let layout = layout.to_string();
        self.ask(Request::Land {
            layout,
            active,
            pane,
            place,
        })
        .layout
    }
}

/// Every installed plugin's layouts, by the name `@tmuxy-layout` asks for
/// each by. One that does not load is in its plugin's log and left out.
pub fn load(dirs: &Dirs, registry: &Registry) -> Layouts {
    let mut layouts = Layouts::default();
    for plugin in registry.plugins.iter().filter(|p| p.manifest.runs_here()) {
        for layout in &plugin.manifest.layouts {
            let name = layout_name(&plugin.name, &layout.id);
            let log = {
                let (dirs, plugin) = (dirs.clone(), plugin.name.clone());
                let name = name.clone();
                move |why: &str| {
                    let line =
                        format!("layout {name} is off until the plugins are reloaded: {why}");
                    tracing::warn!(target: "tmuxy_core::plugins", "{line}");
                    super::log::append(&dirs, &plugin, &line);
                }
            };
            match LayoutModule::load(&plugin.root.join(&layout.file)) {
                Ok(module) => {
                    let settings = super::settings::for_layouts(dirs, plugin);
                    let layout = PluginLayout::new(module, settings, Box::new(log));
                    layouts.insert(name, Arc::new(layout));
                }
                Err(why) => log(&why),
            }
        }
    }
    layouts
}

/// What `@tmuxy-layout` calls a plugin's layout.
pub fn layout_name(plugin: &str, id: &str) -> String {
    format!("{plugin}.{id}")
}

#[cfg(test)]
#[path = "tests_layouts.rs"]
mod tests;
