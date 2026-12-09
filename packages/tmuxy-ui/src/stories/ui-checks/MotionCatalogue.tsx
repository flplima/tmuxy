/**
 * The motion catalogue as a page: one table of every motion, then each demo
 * (`motionList.tsx`) with the motions it plays and its cycle's steps, and a
 * theme face to see them in. A motion's anchor (`#motion-<id>`) is on its
 * own entry, inside the demo that plays it. Where the mock is ahead of the
 * app (it plays a proposal), the table and the entry say so, with the app's
 * timing today beside the proposal's.
 */

import { useEffect, useState } from 'react';
import { applyTheme, STYLESHEET_LOADED_EVENT } from '../../infra/themeManager';
import { BUNDLED_THEMES } from '../../domain/tmuxyConstants.gen';
import { CHECKED, leadText, type DemoEntry, type MotionEntry, type StepInfo } from './motionEntry';
import type { Timing } from './motionReference';
import { DEMOS, MOTIONS } from './motionList';
import { HOLD_MS } from './motionLoop';
import { PlaybackStatus } from './PlaybackStatus';
import './motionPage.css';

/** Above the demos: the theme, and how they play. */
const bar = { display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' } as const;

const cell = { padding: '4px 10px', borderBottom: '1px solid #8884', textAlign: 'left' } as const;

const timed = (t: Timing) => (t.duration === 0 ? 'at once' : `${t.duration}ms, ${t.easing}`);

/** What the app does, beside the mock: the same, or what it does today where the mock is ahead. */
const appSays = (m: MotionEntry) =>
  m.ahead ? `Ahead of the app. The app today: ${m.ahead.today}, ${timed(m.ahead.app)}.` : 'Same';

/** Every motion in one table: duration, easing, and how far a check holds the app to it. */
export function MotionTable() {
  return (
    <table style={{ borderCollapse: 'collapse', fontSize: 14 }}>
      <thead>
        <tr>
          {['Motion', 'Area', 'Duration', 'Easing', 'The app', 'Checked'].map((h) => (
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
            <td style={cell}>{appSays(m)}</td>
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
  // The page starts in the default theme's own sheet, as the app does: its
  // focus colour is darker than the fallback the bare stylesheet carries. Once,
  // so a later render does not put back the default over a picked theme.
  useEffect(() => applyTheme('default', 'auto'), []);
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

/** A motion: when it happens, its timing and source, how far it is checked, and whether the mock is ahead. */
function About({ motion: m }: { motion: MotionEntry }) {
  return (
    <>
      <p>{m.when}</p>
      <p>
        <strong>{m.timing.duration}ms</strong>, {m.timing.easing}. From {m.source}.{' '}
        <em>{CHECKED[m.checked]}.</em>
      </p>
      {m.ahead && (
        <p data-ahead={m.id}>
          <strong>Ahead of the app.</strong> The demo plays the{' '}
          <a href={`#${m.ahead.proposal}`}>proposal</a>. The app today: {m.ahead.today},{' '}
          {timed(m.ahead.app)}.{m.checked === 'app' && ' Its check holds the app to that.'}
        </p>
      )}
    </>
  );
}

const stepText = ({ label, timing, note, lead }: StepInfo) =>
  timing.duration === 0
    ? `${label}: ${leadText(lead)}at once (${note})`
    : `${label}: ${leadText(lead)}${timing.duration}ms, ${timing.easing}${note ? ` (${note})` : ''}`;

const HOLD = `${HOLD_MS / 1000}s`;

/** The cycle, step by step, holds included. */
function Steps({ steps }: { steps: StepInfo[] }) {
  return (
    <>
      <p>
        Each pass: {HOLD} on the start, then
        {steps.length > 1 ? ` ${HOLD} between steps:` : `, and ${HOLD} on its end:`}
      </p>
      <ol>
        {steps.map((step) => (
          <li key={step.label}>{stepText(step)}</li>
        ))}
      </ol>
    </>
  );
}

/** One demo; a demo of one motion carries its anchor, a merged one an anchor per motion. */
function DemoSection({ demo }: { demo: DemoEntry }) {
  const [only] = demo.motions;
  const merged = demo.motions.length > 1;
  const title = `demo-${demo.id}-title`;
  return (
    <section id={merged ? `demo-${demo.id}` : `motion-${only.id}`} aria-labelledby={title}>
      <h3 id={title}>
        {merged ? demo.name : only.name} <small style={{ fontWeight: 400 }}>({only.area})</small>
      </h3>
      <div className="mp-row">
        <div className="mp-mock">
          <demo.Demo />
        </div>
        <div className="mp-text">
          {merged ? (
            demo.motions.map((m) => (
              <div key={m.id} id={`motion-${m.id}`}>
                <h4>{m.name}</h4>
                <About motion={m} />
              </div>
            ))
          ) : (
            <About motion={only} />
          )}
          <Steps steps={demo.steps} />
        </div>
      </div>
    </section>
  );
}

/** Every demo: the motions it plays, its cycle, and the demo itself, played as the toolbar says. */
export function MotionCatalogue() {
  // A face's sheet changes the cell and the pieces' sizes: the demos measure again.
  const [face, setFace] = useState(0);
  return (
    <div className="mp-page">
      <div style={bar}>
        <ThemePicker onLoaded={() => setFace((n) => n + 1)} />
        <PlaybackStatus />
      </div>
      <div key={face}>
        {DEMOS.map((demo) => (
          <DemoSection key={demo.id} demo={demo} />
        ))}
      </div>
    </div>
  );
}
