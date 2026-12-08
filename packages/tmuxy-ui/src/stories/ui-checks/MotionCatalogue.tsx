/**
 * The motion catalogue as a page: one table of every motion, then each with
 * its demo (`motionList.tsx`), and a theme face to see them in.
 */

import { useEffect, useState } from 'react';
import { applyTheme, STYLESHEET_LOADED_EVENT } from '../../infra/themeManager';
import { BUNDLED_THEMES } from '../../domain/tmuxyConstants.gen';
import { CHECKED } from './motionEntry';
import { MOTIONS } from './motionList';
import { PlaybackStatus } from './PlaybackStatus';

/** Above the demos: the theme, and how they play. */
const bar = { display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' } as const;

const cell = { padding: '4px 10px', borderBottom: '1px solid #8884', textAlign: 'left' } as const;

/** Every motion in one table: duration, easing, and how far a check holds the app to it. */
export function MotionTable() {
  return (
    <table style={{ borderCollapse: 'collapse', fontSize: 14 }}>
      <thead>
        <tr>
          {['Motion', 'Area', 'Duration', 'Easing', 'Checked'].map((h) => (
            <th key={h} style={cell} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {MOTIONS.map((m) => (
          <tr key={m.id}>
            <td style={cell}>
              <a href={`#motion-${m.id}`}>{m.name}</a>
            </td>
            <td style={cell}>{m.area}</td>
            <td style={cell}>{m.timing.duration}ms</td>
            <td style={cell}>{m.timing.easing}</td>
            <td style={cell}>{CHECKED[m.checked]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A theme face to see the demos in, put on as the app would, without the app. */
function ThemePicker({ onLoaded }: { onLoaded: () => void }) {
  const [theme, setTheme] = useState('default');
  useEffect(() => {
    window.addEventListener(STYLESHEET_LOADED_EVENT, onLoaded);
    return () => window.removeEventListener(STYLESHEET_LOADED_EVENT, onLoaded);
  }, [onLoaded]);
  return (
    <label style={{ font: '14px sans-serif' }}>
      Theme{' '}
      <select
        value={theme}
        onChange={(e) => {
          // The name comes from the bundled list, never from the control's text.
          const picked = BUNDLED_THEMES.find((t) => t.name === e.target.value);
          if (!picked) return;
          setTheme(picked.name);
          applyTheme(picked.name, 'auto');
        }}
      >
        {BUNDLED_THEMES.map((t) => (
          <option key={t.name} value={t.name}>
            {t.displayName}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Every motion: what it is, its timing and source, and its demo, played as the toolbar says. */
export function MotionCatalogue() {
  // A face's sheet changes the cell and the pieces' sizes: the demos measure again.
  const [face, setFace] = useState(0);
  return (
    <div>
      <div style={bar}>
        <ThemePicker onLoaded={() => setFace((n) => n + 1)} />
        <PlaybackStatus />
      </div>
      <div key={face}>
        {MOTIONS.map(({ id, name, area, when, source, timing, checked, Demo }) => (
          <section key={id} id={`motion-${id}`} aria-labelledby={`motion-${id}-title`}>
            <h3 id={`motion-${id}-title`}>
              {name} <small style={{ fontWeight: 400 }}>({area})</small>
            </h3>
            <p>{when}</p>
            <p>
              <strong>{timing.duration}ms</strong>, {timing.easing}. From {source}.{' '}
              <em>{CHECKED[checked]}.</em>
            </p>
            <Demo />
          </section>
        ))}
      </div>
    </div>
  );
}
