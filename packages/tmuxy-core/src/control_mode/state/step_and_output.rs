use super::*;
use crate::{PaneId, WindowId};

impl StateAggregator {
    /// `step` at an explicit `now`, the clock settling is measured on.
    pub fn step_at(&mut self, event: ControlModeEvent, now: Instant) -> StepResult {
        // A window closing needs the same re-list as one appearing: with
        // renumber-windows on, tmux shifts every later window's index and
        // announces none of them, and the tab strip is ordered by index. So
        // does a window option or index a subscription saw change, and a plugin
        // that says it may have written one (`RELIST_TAG` as a message).
        let is_window_add = match &event {
            ControlModeEvent::WindowAdd { .. }
            | ControlModeEvent::UnlinkedWindowAdd { .. }
            | ControlModeEvent::WindowClose { .. }
            | ControlModeEvent::UnlinkedWindowClose { .. } => true,
            ControlModeEvent::SessionSubscriptionChanged { name, .. } => {
                crate::constants::tmux_formats::relists_windows(name)
            }
            ControlModeEvent::Message { text } => text == crate::tmux_compat::RELIST_TAG,
            _ => false,
        };
        let mut result = self.process_event(event);
        self.count_focus_move();
        let mut effects = Vec::new();
        let send = |batch, commands: Vec<String>| SideEffect::Send { batch, commands };

        // Window setup first, so emissions carry the tagged state. A step that
        // tags a window but asked for no emission (a WindowAdd defers its
        // own) becomes a window change: otherwise the frontend showed an
        // untagged window until the next change, 15s+ in CI under tmux 3.4
        // while the stream was busy with `sync_initial_state`.
        let setup = self.window_setup_commands();
        if !setup.is_empty() {
            effects.push(send(Batch::WindowSetup, setup));
            if !result.state_changed {
                result.state_changed = true;
                result.change_type = ChangeType::Window;
            }
        }

        // Images, clipboard writes and notices before the refreshes, so a
        // consumer has the images and the clipboard by the time the
        // refreshed panes arrive.
        for (pane_id, images) in std::mem::take(&mut result.new_images) {
            if !images.is_empty() {
                effects.push(SideEffect::Notify(Notice::Images { pane_id, images }));
            }
        }
        for (pane_id, text) in std::mem::take(&mut result.clipboard_writes) {
            effects.push(SideEffect::Notify(Notice::Clipboard { pane_id, text }));
        }
        for text in std::mem::take(&mut result.messages) {
            effects.push(SideEffect::Notify(Notice::Message(text)));
        }
        for url in std::mem::take(&mut result.open_urls) {
            effects.push(SideEffect::Notify(Notice::OpenUrl(url)));
        }
        if !result.commands.is_empty() {
            effects.push(send(Batch::Own, std::mem::take(&mut result.commands)));
        }
        for (id, output, error) in std::mem::take(&mut result.command_replies) {
            effects.push(SideEffect::Reply { id, output, error });
        }

        if is_window_add {
            effects.push(send(
                Batch::WindowRelist,
                self.markers.window_relist_commands().to_vec(),
            ));
        }
        if !result.panes_needing_refresh.is_empty() {
            let refresh = self.pane_refresh_commands(&result.panes_needing_refresh);
            effects.push(send(Batch::PaneRefresh, refresh));
        } else if result.relist_panes {
            effects.push(send(
                Batch::PaneRefresh,
                self.markers.pane_refresh_commands(&[]),
            ));
        }
        if let Some(pane_id) = result.resume.take() {
            let resume = self.resume_command(&pane_id);
            effects.push(send(Batch::Resume, vec![resume]));
        }
        if result.state_changed {
            effects.push(SideEffect::Emit(result.change_type));
        }

        // Driven by `change_type`, so a step whose emission settling held
        // back still keeps settling alive.
        self.maybe_extend_settling(result.change_type, now);

        StepResult {
            effects,
            change_type: result.change_type,
        }
    }

    /// Ends settling once `now` passes its deadline, returning the change the
    /// consolidated emission is due for; `None` when no event arrived while
    /// it was armed.
    pub fn tick(&mut self, now: Instant) -> Option<ChangeType> {
        let deadline = self.settling_until?;
        if now < deadline {
            return None;
        }
        let was_awaiting = self.settling_awaiting_first_event;
        self.settling_until = None;
        self.settling_started = None;
        self.settling_awaiting_first_event = false;
        self.suppress_window_emissions = false;
        if was_awaiting {
            return None;
        }
        Some(ChangeType::Other)
    }

    /// The pane a keystroke would reach: the active pane of the active window.
    pub(super) fn active_pane_id(&self) -> Option<PaneId> {
        self.active_window_id
            .as_ref()
            .and_then(|id| self.windows.get(id))
            .and_then(|w| w.active_pane_id.clone())
    }

    /// Whether `pane_id` may have a clipboard write honoured at `now` — the
    /// rate limit of `MIN_CLIPBOARD_INTERVAL` — recording `now` when it may.
    fn clipboard_write_due(&mut self, pane_id: &PaneId, now: Instant) -> bool {
        let Some(pane) = self.panes.get_mut(pane_id) else {
            return false;
        };
        let due = pane
            .last_clipboard_write
            .is_none_or(|last| now.duration_since(last) >= MIN_CLIPBOARD_INTERVAL);
        if due {
            pane.last_clipboard_write = Some(now);
        }
        due
    }

    /// The replies to the cell size queries `pane_id`'s last output asked
    /// (`cell_size`): none while no size is announced, none on a tmux that
    /// answers them itself, and no more than the pane's budget allows.
    pub(in crate::control_mode) fn size_reply_commands(
        &mut self,
        pane_id: &PaneId,
        now: Instant,
    ) -> Vec<String> {
        let cell = self.cell_px;
        let answers_itself = self.caps.answers_pixel_size_queries();
        let Some(pane) = self.panes.get_mut(pane_id) else {
            return Vec::new();
        };
        let queries = std::mem::take(&mut pane.size_queries);
        let Some(cell) = cell.filter(|_| !answers_itself) else {
            return Vec::new();
        };
        queries
            .into_iter()
            .filter(|_| pane.size_replies.take(now))
            .map(|query| {
                let reply = query.reply(cell, pane.width, pane.height);
                cell_size::reply_command(pane_id, &reply)
            })
            .collect()
    }

    pub(super) fn output_result(&mut self, pane_id: PaneId, content: &[u8]) -> ProcessEventResult {
        let (changed, new_imgs, clipboard) = self.handle_output(&pane_id, content);
        let relist_panes = changed
            && self
                .panes
                .get_mut(&pane_id)
                .is_some_and(PaneState::note_widget_marker);
        let new_images = if new_imgs.is_empty() {
            Vec::new()
        } else {
            vec![(pane_id.clone(), new_imgs)]
        };
        let active = self.active_pane_id();
        let clipboard_writes = clipboard
            .and_then(|text| accepted_clipboard_write(&pane_id, active.as_ref(), text))
            .filter(|_| self.clipboard_write_due(&pane_id, Instant::now()))
            .map(|text| vec![(Some(pane_id.clone()), text)])
            .unwrap_or_default();
        let now = Instant::now();
        let mut commands = self
            .panes
            .get_mut(&pane_id)
            .map(|pane| pane.status_commands(now))
            .unwrap_or_default();
        commands.extend(self.size_reply_commands(&pane_id, now));
        ProcessEventResult {
            state_changed: changed,
            panes_needing_refresh: Vec::new(),
            change_type: if changed {
                ChangeType::Output
            } else {
                ChangeType::None
            },
            new_images,
            clipboard_writes,
            commands,
            relist_panes,
            ..Default::default()
        }
    }

    pub(super) fn handle_output(
        &mut self,
        pane_id: &PaneId,
        content: &[u8],
    ) -> (bool, Vec<(u32, super::images::StoredImage)>, Option<String>) {
        // Output for a pane no list-panes or layout has placed is another
        // session's, or a split's that came early: the capture the pane gets
        // when it appears holds it.
        if let Some(pane) = self.panes.get_mut(pane_id) {
            if self.panes_awaiting_capture.contains(pane_id) {
                return (false, Vec::new(), None);
            }
            if pane.window_id.is_some() {
                let store_before: HashSet<u32> = pane.image_store.keys().copied().collect();
                if pane.output_bytes == 0 {
                    debug!(pane = %pane_id, bytes = content.len(), "pane first output");
                }
                pane.output_bytes += content.len() as u64;
                pane.process_output(content);
                // In the order they were drawn, not the store's hash order:
                // the same output told the host its pictures in another
                // order depending on where tmux cut it.
                let mut told = store_before;
                let new_imgs: Vec<(u32, super::images::StoredImage)> = pane
                    .image_store_order
                    .iter()
                    .filter(|id| told.insert(**id))
                    .filter_map(|id| Some((*id, pane.image_store.get(id)?.clone())))
                    .collect();
                let clipboard = pane.take_clipboard();
                return (true, new_imgs, clipboard);
            }
        }
        (false, Vec::new(), None)
    }

    /// `visible` is a zoomed window's visible layout: the panes it names are
    /// drawn at its geometry, every other pane keeps the full layout's.
    pub(super) fn handle_layout_change(
        &mut self,
        window_id: &WindowId,
        layout: &str,
        visible: Option<&str>,
    ) -> Vec<PaneId> {
        self.layout_set(window_id, layout);
        self.parse_layout(window_id, layout, visible)
    }

    /// The window's layout, and the tree of its panes, as `layout` sets them.
    pub(super) fn layout_set(&mut self, window_id: &WindowId, layout: &str) {
        if let Some(window) = self.windows.get_mut(window_id) {
            window.layout = layout.to_string();
            window.pane_tree = crate::layout::parse(layout)
                .as_ref()
                .map(crate::layout::PaneTree::from);
        }
    }

    /// The authoritative pane geometry: a pane the layout names is created
    /// if new, one of this window's it leaves out is removed. Returns the
    /// panes that need a capture.
    ///
    /// tmux's layout format: `checksum,WxH,x,y,pane-id` (leaf),
    /// `checksum,WxH,x,y[children]` (vertical split) or
    /// `checksum,WxH,x,y{children}` (horizontal split).
    fn parse_layout(
        &mut self,
        window_id: &WindowId,
        layout: &str,
        visible: Option<&str>,
    ) -> Vec<PaneId> {
        let parsed_panes = layout_panes(layout);
        if parsed_panes.is_empty() {
            return Vec::new();
        }
        let mut drawn: HashMap<PaneId, LayoutPane> = visible
            .map(layout_panes)
            .unwrap_or_default()
            .into_iter()
            .map(|lp| (lp.id.clone(), lp))
            .collect();
        let parsed_panes: Vec<LayoutPane> = parsed_panes
            .into_iter()
            .map(|lp| LayoutPane {
                place: lp.place,
                ..drawn.remove(&lp.id).unwrap_or(lp)
            })
            .map(|cell| self.pane_in_cell(window_id, cell))
            .collect();

        let active_pane_id = self
            .windows
            .get(window_id)
            .and_then(|w| w.active_pane_id.clone());

        let mut resized_panes = Vec::new();
        let mut seen_panes: HashSet<PaneId> = HashSet::new();

        for lp in &parsed_panes {
            seen_panes.insert(lp.id.clone());

            if let Some(pane) = self.panes.get_mut(&lp.id) {
                // Its index is where `list-panes` (or a verb's swaps,
                // `arrange_ops.rs`) put it: a layout names cells, not list places.
                pane.x = lp.x;
                pane.y = lp.y;
                let moved_window = !pane.in_window(window_id);
                let was_resized = pane.resize(lp.width, lp.height);
                if moved_window {
                    // break-pane, swap-pane: see `panes_awaiting_capture`.
                    pane.move_to_window(window_id.clone());
                    self.panes_awaiting_capture.insert(lp.id.clone());
                }
                if was_resized || moved_window {
                    resized_panes.push(lp.id.clone());
                }
            } else {
                self.make_place(window_id, lp.place);
                let mut pane = self.arriving_pane(&lp.id, lp.width, lp.height);
                pane.window_id = Some(window_id.clone());
                pane.index = lp.place;
                pane.x = lp.x;
                pane.y = lp.y;
                pane.active = active_pane_id.as_ref() == Some(&lp.id);
                self.panes.insert(lp.id.clone(), pane);
                resized_panes.push(lp.id.clone());
            }
        }

        let gone: Vec<PaneId> = self
            .panes
            .iter()
            .filter(|(id, pane)| pane.in_window(window_id) && !seen_panes.contains(*id))
            .map(|(id, _)| id.clone())
            .collect();
        for pane_id in &gone {
            self.drop_pane(pane_id);
        }

        // A dead pane's entry would hold `initial_state_ready` back forever.
        self.prune_capture_bookkeeping();

        resized_panes
    }
}

/// The panes of a tmux layout string, past its checksum prefix.
fn layout_panes(layout: &str) -> Vec<LayoutPane> {
    layout
        .split_once(',')
        .map(|(_, rest)| parse_layout_panes(rest))
        .unwrap_or_default()
}

pub(super) struct LayoutPane {
    pub(super) id: PaneId,
    /// Where the pane is among the layout's leaves.
    pub(super) place: u32,
    pub(super) x: u32,
    pub(super) y: u32,
    pub(super) width: u32,
    pub(super) height: u32,
}

/// The leaves of a tmux layout string, in order; positions are relative to
/// the window origin. A layout that does not parse yields no panes.
pub(super) fn parse_layout_panes(layout: &str) -> Vec<LayoutPane> {
    fn leaves(node: &crate::layout::Node, out: &mut Vec<LayoutPane>) {
        match node {
            crate::layout::Node::Leaf { w, h, x, y, pane } => out.push(LayoutPane {
                id: PaneId::from_number(*pane),
                place: u32::try_from(out.len()).unwrap_or(u32::MAX),
                x: *x,
                y: *y,
                width: *w,
                height: *h,
            }),
            crate::layout::Node::Split { children, .. } => {
                for child in children {
                    leaves(child, out);
                }
            }
        }
    }
    let mut panes = Vec::new();
    if let Some(root) = crate::layout::parse(layout) {
        leaves(&root, &mut panes);
    }
    panes
}
