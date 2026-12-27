/**
 * The app at its own size, on a watch: the page is made as wide as the app
 * needs and the browser shrinks it to the screen, as it does any page made for
 * a desktop. So the picture is the app's own, only smaller.
 *
 * The watch hides its address bar while a page scrolls down, an animated
 * scroll by the page included (an instant one leaves it). So the page starts
 * with a lead that is scrolled away on opening, and the app fits the screen
 * the bar leaves.
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The lead, as a part of the screen's width: 80px of 208. At 40 the bar started to go and came back. */
const LEAD = 80 / 208;
/** The page and the address bar have stopped moving after this long without a move. */
const STILL_MS = 150;

/** The page that holds an app of `app` on a screen `tall` times as high as it is wide. */
export function pageFor(app: Size, tall: number) {
  const width = Math.ceil(Math.max(app.width, app.height / tall));
  return { width, height: Math.floor(width * tall), lead: Math.round(width * LEAD) };
}

export interface PageFit {
  /** The app's size changed: fit the page to it. */
  readonly fit: (app: Size) => void;
}

export function createPageFit(root: HTMLElement, viewport: HTMLMetaElement): PageFit {
  let app: Size | null = null;
  // The screen's shape without the address bar: the tallest one seen.
  let tall = window.innerHeight / window.innerWidth;
  let lead = 0;
  let settling = true;
  let timer: number | undefined;

  const apply = () => {
    if (!app) return;
    const page = pageFor(app, tall);
    lead = page.lead;
    // The default minimum, 0.25, is too close a look for a wide session.
    viewport.content = `width=${page.width}, minimum-scale=0.05`;
    root.style.width = `${app.width}px`;
    root.style.height = `${app.height}px`;
    document.body.style.paddingTop = `${lead}px`;
    document.body.style.minHeight = `${page.height}px`;
  };

  /**
   * The bar moves the page as it goes, and a change drawn on the way can stop
   * the scroll short: once all is still, the scroll is put right.
   */
  const onMove = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const seen = window.innerHeight / window.innerWidth;
      if (seen > tall) {
        tall = seen;
        apply();
      }
      if (settling) window.scrollTo(0, lead);
      settling = false;
    }, STILL_MS);
  };
  window.addEventListener('resize', onMove);
  window.addEventListener('scroll', onMove, { passive: true });
  // A finger on the page takes the scroll over.
  window.addEventListener('touchstart', () => (settling = false), { passive: true });

  return {
    fit: (next) => {
      if (app && app.width === next.width && app.height === next.height) return;
      app = next;
      apply();
      settling = true;
      window.requestAnimationFrame(() => window.scrollTo({ top: lead, behavior: 'smooth' }));
    },
  };
}
