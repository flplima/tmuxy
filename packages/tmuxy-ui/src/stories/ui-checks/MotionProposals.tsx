/**
 * The `Proposed pane motions` section of the `Every motion` page: a summary
 * table, the proposed look, then each proposal (`motionsProposed.tsx`,
 * `motionsGroups.tsx`) with what is off today, what it would do, its timing,
 * and its two demos side by side, the app today on the left and the mock on
 * the right. Then the pane motions looked at and left alone. The mocks
 * already move this way; the app does not yet, and no check holds it to it.
 */

import { leadText, type StepInfo } from './motionEntry';
import { PROPOSALS, type Proposal } from './motionsProposed';
import { PlaybackStatus } from './PlaybackStatus';
import { StackLook } from './StackLook';
import './motionPage.css';

const cell = {
  padding: '4px 10px',
  borderBottom: '1px solid #8884',
  textAlign: 'left',
  verticalAlign: 'top',
} as const;

const notice = { border: '1px solid #8888', padding: '8px 12px', margin: '12px 0' } as const;

const stepText = ({ label, timing, note, lead }: StepInfo) =>
  timing.duration === 0
    ? `${label}: ${leadText(lead)}at once${note ? ` (${note})` : ''}`
    : `${label}: ${leadText(lead)}${timing.duration}ms, ${timing.easing}${note ? `; ${note}` : ''}`;

/** Every proposal in one table: one row per motion it changes. */
export function ProposalTable() {
  return (
    <table style={{ borderCollapse: 'collapse', fontSize: 14 }}>
      <thead>
        <tr>
          {['Motion', 'App today', 'Mock (proposed)', 'Why', 'In the app'].map((h) => (
            <th key={h} style={cell} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {PROPOSALS.flatMap((p) =>
          p.rows.map((r) => (
            <tr key={r.motion}>
              <td style={cell}>
                <a href={`#${p.id}`}>{r.motion}</a>
              </td>
              <td style={cell}>{r.now}</td>
              <td style={cell}>{r.proposed}</td>
              <td style={cell}>{r.why}</td>
              <td style={cell}>
                {r.cost ?? p.cost}: <code>{r.files ?? p.files}</code>
              </td>
            </tr>
          )),
        )}
      </tbody>
    </table>
  );
}

function Steps({ title, steps }: { title: string; steps: StepInfo[] }) {
  return (
    <>
      <p style={{ marginBottom: 0 }}>{title}</p>
      <ol style={{ marginTop: 4 }}>
        {steps.map((s) => (
          <li key={s.label}>{stepText(s)}</li>
        ))}
      </ol>
    </>
  );
}

function ProposalSection({ proposal: p }: { proposal: Proposal }) {
  const title = `${p.id}-title`;
  return (
    <section id={p.id} aria-labelledby={title} data-proposal={p.id}>
      <h3 id={title}>{p.name}</h3>
      <p>
        <strong>Today.</strong> {p.today}
      </p>
      <p>
        <strong>Proposed.</strong> {p.change}
      </p>
      <div className="mp-pair">
        <div>
          <Steps title="App today, each step:" steps={p.now} />
        </div>
        <div>
          <Steps title="Mock (proposed), each step:" steps={p.proposed} />
        </div>
      </div>
      <p>
        <strong>Reduced motion.</strong> {p.reduced}
      </p>
      <p>
        <strong>In the app</strong> ({p.cost}, <code>{p.files}</code>). {p.build}
      </p>
      <p>A shorter step holds until its partner ends, so the two demos stay in step.</p>
      <p.Demo />
    </section>
  );
}

/**
 * Where every mock looks unlike the app, on purpose: the proposed look
 * (`aheadLook.css`), a stack's folded rows. Each item: what the mock draws, then what the app draws
 * today.
 */
const PROPOSED_LOOK: [string, string, string][] = [
  [
    'Pane stack',
    'each row folded to its header is a card behind the open one: one step back it stands in 12px from each side and is drawn at 0.8; each step further, 12px more and 0.8 of the one in front, up to five steps (0.8, 0.64, 0.51, 0.41, 0.33). All the folded rows share a fixed area two rows tall, so the open row always keeps the tab’s rows minus two (below).',
    'every folded row two rows of its own, as wide as the open one, at full strength.',
  ],
];

/** Pane motions looked at, and why each is fine as it is. */
const LEFT_ALONE: [string, string][] = [
  [
    'Resize',
    'the boxes glide on one clock and keep their edges together; the text keeps its cells and is clipped, never stretched.',
  ],
  [
    'Stack, stack rows, unstack',
    'the same clock as a resize; a folding row clips down to its header, which is what it keeps.',
  ],
  ['Divider drag', 'it follows the pointer; any easing there would make it lag the hand.'],
  [
    'Divider moves',
    'it is an invisible hit area (the line you see is the panes’ outline), so its own 100ms linear clock cannot be seen.',
  ],
  [
    'Drop ghost',
    '60ms follows the target without lagging the pointer. Panes do not make way during a drag, which is right: the ghost says where the pane lands, and nothing moves under the pointer.',
  ],
  [
    'Swipe between panes (phone)',
    'its settle already takes its length from the finger’s speed, so it carries the swipe on instead of starting a new motion.',
  ],
];

export function MotionProposals() {
  return (
    <div data-motion-proposals className="mp-page">
      <p style={notice}>
        <strong>The mocks already move this way; the app does not yet.</strong> Every mock on this
        page plays these motions as proposed, from <code>motionSpecs.ts</code>. Here each one plays
        twice over the same scene, in step: <strong>App today</strong> on the left, from{' '}
        <code>motionReference.ts</code>, and <strong>Mock (proposed)</strong> on the right. The
        motion checks still hold the app to its motion today; no check compares a proposal with the
        app.
      </p>
      <PlaybackStatus />
      <ProposalTable />
      <h3 id="proposed-look">Proposed look</h3>
      <p>
        Every mock draws this look: on this page, both sides of a pair. No static UI check draws a
        stack.
      </p>
      <ul data-proposed-look>
        {PROPOSED_LOOK.map(([what, mock, app]) => (
          <li key={what}>
            <strong>{what}</strong>: {mock} The app today: {app}
          </li>
        ))}
      </ul>
      <StackLook />
      <p>
        <strong>Timing.</strong> The pane curve puts a third of the travel in the first frame and
        four fifths in the first three, so today’s 150, 160 and 180ms all read as a quick move and a
        soft landing. That suits a keyboard user who splits often, and the proposals keep it. It
        also means the first frame carries the story: where a pane comes from has to be right there.
        The proposals add one rule: what leaves is shorter than what comes.
      </p>
      <p>
        <strong>A second action mid-motion.</strong> The boxes are CSS transitions, which start
        again from where a box is drawn, so a resize during a split glides on without a jump. A
        split’s FLIP takes its start from the last layout, not from where the pane is drawn: a
        second split mid-glide would jump. It should start from the drawn box, and any proposal here
        that adds a leaving pane should drop it at once if another change arrives.
      </p>
      {PROPOSALS.map((p) => (
        <ProposalSection key={p.id} proposal={p} />
      ))}
      <h3>Looked at and left alone</h3>
      <ul>
        {LEFT_ALONE.map(([motion, why]) => (
          <li key={motion}>
            <strong>{motion}</strong>: {why}
          </li>
        ))}
      </ul>
    </div>
  );
}
