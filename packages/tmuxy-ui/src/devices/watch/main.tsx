/**
 * The watch page (`/?device=watch`, served as `watch.html`): the app as it is,
 * its tabs, the active tab's panes and the status line, shrunk to an Apple
 * Watch. It only looks: the root is inert, so no tap or key reaches the app, and
 * its transport sends nothing but reads (viewOnlyTransport.ts).
 */
import ReactDOM from 'react-dom/client';
import App from '../../App';
import { AppErrorBoundary } from '../../components/AppErrorBoundary';
import { loadThemePref } from '../../infra/prefs';
import { applyTheme } from '../../infra/themeManager';
import { AppProvider } from '../../machines/AppContext';
import { createPageFit } from './fitPage';
import { FitToSession } from './FitToSession';
import { ViewOnlyTransportLive } from './viewOnlyTransport';
import '../../fonts/nerd-font.css';
import '../../standalone.css';
import './watch.css';

const savedTheme = loadThemePref();
applyTheme(savedTheme.theme, savedTheme.mode);

document.fonts.load("12px 'FiraCode Nerd Font'").then(
  (faces) => document.documentElement.classList.toggle('no-web-fonts', faces.length === 0),
  () => document.documentElement.classList.add('no-web-fonts'),
);

const root = document.getElementById('root')!;
const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!;
const page = createPageFit(root, viewport);

ReactDOM.createRoot(root).render(
  <AppErrorBoundary>
    <AppProvider
      transport={ViewOnlyTransportLive}
      config={{ phoneLayout: false, phoneLandscape: false, requireFocus: true }}
    >
      <FitToSession page={page} />
      <App />
    </AppProvider>
  </AppErrorBoundary>,
);
