/**
 * Transient-frame sampler and anomaly detector for layout transitions.
 *
 * Samples every animation frame in the browser during a transition (group
 * switch, split/close, zoom/unzoom, float open/close, tab create/switch/close)
 * and flags single-frame glitches that end-state assertions miss: bare windows,
 * collapsed pane boxes, empty active panes, unexpected dims and phantom tabs.
 */

const DEFAULT_MIN_OPACITY = 0.9;

const PHANTOM_TAB_PATTERNS = [/^__/, /^float$/i, /^sidebar-(?:left|right)$/i];

/**
 * Whether a tab strip label belongs to an internal chrome, float or stash
 * window that must never appear as a user tab.
 */
function isPhantomTabLabel(label) {
  const trimmed = String(label ?? '').trim();
  if (!trimmed) return true;
  return PHANTOM_TAB_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Inspect recorded animation-frame snapshots and return every transient anomaly
 * that violates `rules`.
 *
 * @param {Array<object>} samples
 * @param {object} [rules]
 * @param {boolean} [rules.allowBareWindow=false]
 * @param {boolean} [rules.expectNonEmpty=false]
 * @param {boolean} [rules.forbidDim=false]
 * @param {number} [rules.minOpacity=0.9]
 * @param {number} [rules.maxTabs]
 * @param {boolean} [rules.forbidPhantomTabs=true]
 * @returns {Array<{kind: string, frame: number, t: number, detail: string}>}
 */
function findTransientAnomalies(samples, rules = {}) {
  const {
    allowBareWindow = false,
    expectNonEmpty = false,
    forbidDim = false,
    minOpacity = DEFAULT_MIN_OPACITY,
    maxTabs,
    forbidPhantomTabs = true,
  } = rules;

  const anomalies = [];

  for (const sample of samples) {
    const { frame, t } = sample;
    const isBare = sample.visiblePanes === 0;

    if (!allowBareWindow && isBare) {
      anomalies.push({
        kind: 'bareWindow',
        frame,
        t,
        detail: 'visiblePanes=0 (every tiled pane vanished)',
      });
    }

    const collapsed = sample.collapsedPanes ?? [];
    if (collapsed.length > 0) {
      anomalies.push({
        kind: 'collapsedPane',
        frame,
        t,
        detail: `collapsed panes (<20px): ${collapsed.join(', ')}`,
      });
    }

    if (expectNonEmpty && !isBare && (sample.activeTextLen ?? 0) === 0) {
      anomalies.push({
        kind: 'emptyPane',
        frame,
        t,
        detail: `activePane=${sample.activePaneId ?? 'none'} activeTextLen=0`,
      });
    }

    if (forbidDim && !isBare) {
      const dimClasses = sample.dimClasses ?? [];
      const lowOpacity =
        typeof sample.minPaneOpacity === 'number' && sample.minPaneOpacity < minOpacity;
      if (lowOpacity || dimClasses.length > 0) {
        const parts = [];
        if (lowOpacity) parts.push(`minPaneOpacity=${sample.minPaneOpacity} < ${minOpacity}`);
        if (dimClasses.length > 0) parts.push(`dimClasses=[${dimClasses.join(', ')}]`);
        anomalies.push({
          kind: 'dimmedPane',
          frame,
          t,
          detail: parts.join('; '),
        });
      }
    }

    const labels = sample.tabLabels ?? [];
    const overMax = typeof maxTabs === 'number' && (sample.tabCount ?? 0) > maxTabs;
    const badLabels = forbidPhantomTabs ? labels.filter(isPhantomTabLabel) : [];
    if (overMax || badLabels.length > 0) {
      const parts = [];
      if (overMax) parts.push(`tabCount=${sample.tabCount} > maxTabs=${maxTabs}`);
      if (badLabels.length > 0) parts.push(`phantomLabels=${JSON.stringify(badLabels)}`);
      parts.push(`tabLabels=${JSON.stringify(labels)}`);
      anomalies.push({
        kind: 'phantomTab',
        frame,
        t,
        detail: parts.join('; '),
      });
    }
  }

  return anomalies;
}

/**
 * Start a `requestAnimationFrame` sampler in `page` that records every painted
 * frame until `stop()` is awaited.
 *
 * `stop()` cancels the rAF loop, asserts at least 2 frames were observed, and
 * returns `{ frames, samples, anomalies }`.
 */
async function watchTransientFrames(page, rules = {}) {
  await page.evaluate(() => {
    const start = performance.now();
    const samples = [];
    let frame = 0;
    let on = true;
    let rafId = 0;

    const effectiveOpacity = (el) => {
      let o = 1;
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        o *= Number(getComputedStyle(n).opacity);
      }
      return o;
    };

    const contentOpacityOf = (el) => {
      const content = el?.querySelector('.pane-content');
      return content ? Number(getComputedStyle(content).opacity) : 1;
    };

    const readSample = () => {
      frame += 1;
      const t = Math.round(performance.now() - start);
      const items = [...document.querySelectorAll('.pane-layout .pane-layout-item')];
      let visiblePanes = 0;
      const collapsedPanes = [];
      const drawnItems = [];
      let activeItem = null;
      let switchOutItem = null;

      for (const el of items) {
        const cls = el.classList;
        if (
          cls.contains('pane-window-hidden') ||
          cls.contains('pane-zoom-collapsing') ||
          cls.contains('pane-leaving') ||
          cls.contains('pane-group-joining')
        ) {
          continue;
        }
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        const op = effectiveOpacity(el);
        if (r.width >= 1 && r.height >= 1 && op > 0.05) {
          visiblePanes += 1;
          drawnItems.push({ el, op });
        }
        if (cls.contains('pane-group-switch-out')) {
          switchOutItem = el;
        }
        if (!el.hasAttribute('inert')) {
          if (cls.contains('pane-active')) {
            activeItem = el;
          }
          if (
            !cls.contains('pane-entering') &&
            !cls.contains('pane-stack-card') &&
            (r.width < 20 || r.height < 20)
          ) {
            collapsedPanes.push(el.dataset.paneId || 'unknown');
          }
        }
      }

      const activePaneId = activeItem?.dataset.paneId ?? null;
      const activeTerm =
        activeItem?.querySelector('.terminal-content') ??
        activeItem?.querySelector('.pane-content') ??
        null;
      const activeTextLen = activeTerm ? (activeTerm.textContent || '').trim().length : 0;

      let minPaneOpacity = 1;
      const dimClasses = [];
      if (visiblePanes === 0) {
        minPaneOpacity = 0;
      } else if (activeItem) {
        const inOp = effectiveOpacity(activeItem);
        const activeContentOp = contentOpacityOf(activeItem);
        let slotOp = activeItem.classList.contains('pane-entering') ? 1 : inOp;
        if (activeItem.classList.contains('pane-group-switch-in')) {
          const outOp = switchOutItem ? effectiveOpacity(switchOutItem) : 0;
          slotOp = 1 - (1 - inOp) * (1 - outOp);
          if (switchOutItem) {
            const outContentOp = contentOpacityOf(switchOutItem);
            minPaneOpacity = Math.min(minPaneOpacity, outContentOp);
            if (switchOutItem.classList.contains('pane-inactive') && outContentOp < 0.9) {
              dimClasses.push('pane-inactive');
            }
          }
        }
        minPaneOpacity = Math.min(minPaneOpacity, slotOp, activeContentOp);
      } else {
        const maxContentOp = drawnItems.reduce(
          (best, d) => Math.max(best, contentOpacityOf(d.el)),
          0,
        );
        minPaneOpacity = maxContentOp;
        if (drawnItems.every((d) => d.el.classList.contains('pane-inactive'))) {
          dimClasses.push('pane-inactive');
        }
      }
      minPaneOpacity = Math.round(minPaneOpacity * 1000) / 1000;

      const tabs = [...document.querySelectorAll('.tab-list .tab-name[role="tab"]')];
      const tabLabels = tabs.map((tab) => {
        const labelEl = tab.querySelector('.tab-name-label');
        return (labelEl ? labelEl.textContent : tab.textContent || '').trim();
      });

      samples.push({
        frame,
        t,
        visiblePanes,
        collapsedPanes,
        activePaneId,
        activeTextLen,
        minPaneOpacity,
        dimClasses,
        tabCount: tabs.length,
        tabLabels,
      });
    };

    const tick = () => {
      if (!on) return;
      readSample();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    window.__tmuxyTransientSampler = () =>
      new Promise((resolve) => {
        const finish = () => {
          on = false;
          cancelAnimationFrame(rafId);
          delete window.__tmuxyTransientSampler;
          resolve({ frames: samples.length, samples });
        };
        requestAnimationFrame(() => requestAnimationFrame(finish));
      });
  });

  return {
    async stop() {
      const recorded = await page.evaluate(() => window.__tmuxyTransientSampler());
      const frames = recorded?.frames ?? 0;
      const samples = recorded?.samples ?? [];
      if (frames < 2) {
        throw new Error(
          `watchTransientFrames observed only ${frames} frame(s); expected at least 2`,
        );
      }
      const anomalies = findTransientAnomalies(samples, rules);
      return { frames, samples, anomalies };
    },
  };
}

module.exports = {
  findTransientAnomalies,
  isPhantomTabLabel,
  watchTransientFrames,
};
