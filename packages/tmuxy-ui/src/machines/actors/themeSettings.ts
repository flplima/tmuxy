/**
 * The theme settings on their way in, held against the ones on their way
 * out. The app draws a pick or a switch at once and tells the backend; an
 * answer read before the backend had kept it would draw the old one over it.
 * Such an answer is set aside, and the settings are read again once every
 * change has been answered. A refused change is read again too, which takes
 * what the app drew back to what the session has.
 */

import type { BackendCall, PlainCall } from '../../domain/backendCalls';
import type { ThemeSettings } from '../../domain/wire';
import { parseThemeMode } from '../../domain/wireSettings';
import type { PromptRunners } from './promptActions';
import { withTransport } from './withTransport';

/** The commands that change what `get_theme_settings` answers. */
const WRITES: ReadonlySet<BackendCall['cmd']> = new Set([
  'set_theme',
  'set_theme_mode',
  'set_cursor_blink',
  'set_smooth_cursor',
  'set_option_as_meta',
  'set_send_ask',
  'set_transparency',
]);

/** What to do once a change is answered, by how it was. */
interface Answered {
  onSuccess?: () => void;
  onFailure?: () => void;
}

export interface ThemeSettingsFeed {
  read(): void;
  /** The backend sent the settings on its own. */
  pushed(settings: ThemeSettings): void;
  /** `call` is going out. */
  sending(call: PlainCall): Answered;
}

export function themeSettingsFeed({ run, parent }: PromptRunners): ThemeSettingsFeed {
  let sent = 0;
  let unanswered = 0;
  let stale = false;

  const read = () => {
    const asOf = sent;
    run(
      withTransport((t) => t.call('get_theme_settings', {})),
      {
        onSuccess: (settings) => accept(settings, asOf),
        logPrefix: 'get_theme_settings',
        silentFail: true,
      },
    );
  };

  const readAgain = () => {
    if (unanswered > 0 || !stale) return;
    stale = false;
    read();
  };

  /** `asOf` is how many changes had gone out when `settings` was asked for. */
  const accept = (settings: ThemeSettings, asOf: number) => {
    if (unanswered > 0 || asOf !== sent) {
      stale = true;
      readAgain();
      return;
    }
    parent.send({
      type: 'THEME_SETTINGS_RECEIVED',
      theme: settings.theme || 'default',
      mode: parseThemeMode(settings.mode),
      appearance: settings.appearance,
      cssVars: settings.cssVars,
      icons: settings.icons,
      pinned: settings.pinned,
    });
  };

  const answered = (refused: boolean) => () => {
    unanswered -= 1;
    stale ||= refused;
    readAgain();
  };

  return {
    read,
    pushed: (settings) => accept(settings, sent),
    sending: (call) => {
      if (!WRITES.has(call.cmd)) return {};
      sent += 1;
      unanswered += 1;
      return { onSuccess: answered(false), onFailure: answered(true) };
    },
  };
}
