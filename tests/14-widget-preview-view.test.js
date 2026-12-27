/**
 * A page keeps its view (`tmuxy.keep`, `tmuxy.view`): the tab it shows and
 * where it is scrolled to outlive its frame. A reload (the file changed, the
 * theme changed) and a page that is not drawn for a while (another tab, a
 * hidden group member, behind a zoomed pane) both come back as they were
 * (docs/PLUGIN-API-PAGES.md, docs/INVARIANTS.md "page-view-kept").
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  waitForShellPrompt,
  waitForPaneCount,
  waitForLayoutSettled,
  splitPaneKeyboard,
  navigatePaneKeyboard,
  sendPrefixCommand,
  createWindowKeyboard,
  nextWindowKeyboard,
  clickPaneGroupAdd,
  clickGroupTab,
  waitForGroupTabs,
  clickMenuItem,
} = require('./helpers');
const { waitUntil } = require('./helpers/wait');
const { tmuxWindow } = require('./helpers/tmux-read');
const {
  activePreview,
  clickInPage,
  openPreview,
  previewFrame,
  waitForPage,
} = require('./helpers/preview-widget');

/** How far a scroll may be off, in pixels, after the page was drawn again. */
const SCROLL_SLACK = 2;

/**
 * A page taller than its pane with two tabs. It shows the tab `tmuxy.view`
 * names at load, keeps the tab a click picks, and marks itself at load so a
 * new page can be told from the same one.
 */
const page = (note) => `<!doctype html><html><head><title>Kept</title>
<script>
  window.loaded = Math.random();
  window.show = (n) => {
    for (const id of [1, 2]) {
      document.getElementById('panel' + id).style.display = id === n ? 'block' : 'none';
    }
  };
  window.pick = (n) => { window.show(n); tmuxy.keep({ tab: n }); };
</script></head><body style="margin: 0; font-size: 14px">
<button id="tab1" style="font-size: 18px" onclick="pick(1)">tab 1</button>
<button id="tab2" style="font-size: 18px" onclick="pick(2)">tab 2</button>
<p>${note}</p>
<div id="panel1" style="height: 3000px">panel one</div>
<div id="panel2" style="height: 3000px">panel two</div>
<script>window.show((tmuxy.view && tmuxy.view.tab) || 1);</script>
</body></html>\n`;

describeE2E('Scenario: a page keeps its view', {}, (ctx) => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-view-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);

  /** What the user sees of the page in its frame: the drawn tab, scrolled to, and which page it is. */
  const looks = async () => {
    const frame = previewFrame(ctx.page);
    if (!frame) return null;
    return frame
      .evaluate(() => {
        const drawn = (id) => {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          return (
            getComputedStyle(el).display !== 'none' &&
            r.height > 0 &&
            r.bottom > 0 &&
            r.top < window.innerHeight &&
            r.left < window.innerWidth
          );
        };
        return {
          tab: drawn('panel2') ? 2 : drawn('panel1') ? 1 : 0,
          scrollY: Math.round(window.scrollY),
          loaded: window.loaded,
        };
      })
      .catch(() => null);
  };

  /** Wait until the page draws tab 2, scrolled to `y`; a new page when `notLoaded` is the old one's mark. */
  const waitForView = (y, notLoaded) => {
    let last = null;
    return waitUntil(
      async () => {
        last = await looks();
        const shown = await activePreview(ctx.page);
        return (
          last &&
          shown.frames === 1 &&
          shown.frame.box.height > 0 &&
          last.tab === 2 &&
          Math.abs(last.scrollY - y) <= SCROLL_SLACK &&
          (notLoaded === undefined || last.loaded !== notLoaded) &&
          last
        );
      },
      {
        what: `the page to draw tab 2 scrolled to ${y}${notLoaded === undefined ? '' : ' as a new page'}`,
        saw: () => JSON.stringify(last),
      },
    );
  };

  /** Open the page, pick tab 2 with a click and scroll it with the wheel; resolves with what is drawn. */
  const openAndScroll = async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);
    write('kept.html', page('first'));
    await openPreview(ctx, path.join(dir, 'kept.html'));
    await waitForPage(ctx, 'Kept');
    await clickInPage(ctx, 'tab2');
    await waitUntil(async () => (await looks())?.tab === 2, { what: 'tab 2 to be drawn' });
    const box = await (await ctx.page.$('iframe.preview-frame')).boundingBox();
    await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await waitUntil(
      async () => {
        if ((await activePreview(ctx.page)).frame?.scrollY > 200) return true;
        await ctx.page.mouse.wheel(0, 200);
        return false;
      },
      { what: 'the page to scroll' },
    );
    // The app has the scroll position the page last reported, and the page has settled there.
    const seen = await waitUntil(
      async () => {
        const shown = await activePreview(ctx.page);
        const now = await looks();
        return now && now.scrollY === shown.frame.scrollY && now;
      },
      { what: 'the reported scroll to match the page' },
    );
    return seen;
  };

  /** Wait until tmux has the session's tab zoomed, or not. */
  const waitForZoom = (zoomed) =>
    waitUntil(() => tmuxWindow(ctx.session.name).zoomed === zoomed, {
      what: `tmux to report the tab ${zoomed ? 'zoomed' : 'not zoomed'}`,
    });

  /** Whether the app is drawn in its light mode. */
  const paintedLight = () =>
    ctx.page.evaluate(() => document.documentElement.classList.contains('theme-light'));

  test('a page drawn again after its file or the theme changed opens on the tab and the scroll it had', async () => {
    const before = await openAndScroll();

    write('kept.html', page('second'));
    const afterFile = await waitForView(before.scrollY, before.loaded);

    // The other mode, picked from the menu: the preview's theme is a new one.
    const light = await paintedLight();
    await clickMenuItem(ctx.page, ['View', 'Theme', light ? 'Dark Mode' : 'Light Mode']);
    await waitForView(before.scrollY, afterFile.loaded);
  }, 180000);

  test('a page that was not drawn (another tab, a hidden group member, behind a zoomed pane) comes back on the tab and the scroll it had', async () => {
    let seen = await openAndScroll();
    /** The page is drawn on tab 2 where it was; `renewed`: it is a new page, so the value came back through the app. */
    const back = async (renewed) => {
      seen = await waitForView(seen.scrollY, renewed ? seen.loaded : undefined);
    };

    // Another tab, and back: the page stays mounted under the other tab.
    await createWindowKeyboard(ctx.page);
    await nextWindowKeyboard(ctx.page);
    await back(false);

    // Another member of the pane's group, and back: the page's frame goes.
    await clickPaneGroupAdd(ctx.page);
    await waitForGroupTabs(ctx.page, 2);
    await clickGroupTab(ctx.page, 0);
    await back(true);

    // Behind a zoomed pane, and back.
    await splitPaneKeyboard(ctx.page, 'vertical');
    await waitForPaneCount(ctx.page, 2);
    await waitForShellPrompt(ctx.page);
    await sendPrefixCommand(ctx.page, 'z');
    await waitForZoom(true);
    await waitForLayoutSettled(ctx.page);
    await sendPrefixCommand(ctx.page, 'z');
    await waitForZoom(false);
    await waitForLayoutSettled(ctx.page);
    await navigatePaneKeyboard(ctx.page, 'left');
    await back(false);
  }, 240000);
});
