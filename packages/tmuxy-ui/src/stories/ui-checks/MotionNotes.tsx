/**
 * The `Notes on pane motion` section of the `Every motion` page: the stack
 * look (one, three and five folded rows in the fixed fold area), how the
 * pane clock reads, what a second action mid-motion does, and the pane
 * motions looked at and left alone.
 */

import { StackLook } from './StackLook';
import './motionPage.css';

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
    '60ms follows the target without lagging the pointer. Panes do not make way during a plain drag, which is right: the ghost says where the pane lands, and nothing moves under the pointer.',
  ],
  [
    'Swipe between panes (phone)',
    'its settle already takes its length from the finger’s speed, so it carries the swipe on instead of starting a new motion.',
  ],
];

export function MotionNotes() {
  return (
    <div data-motion-notes className="mp-page">
      <h3 id="stack-look">Pane stack</h3>
      <StackLook />
      <p>
        <strong>Timing.</strong> The pane curve puts a third of the travel in the first frame and
        four fifths in the first three, so 150, 160 and 180ms all read as a quick move and a soft
        landing. That suits a keyboard user who splits often. It also means the first frame carries
        the story: where a pane comes from has to be right there. What leaves is shorter than what
        comes.
      </p>
      <p>
        <strong>A second action mid-motion.</strong> The boxes are CSS transitions, which start
        again from where a box is drawn, so a resize during a split glides on without a jump, and a
        split mid-glide opens from the edge drawn. A leaving pane is dropped at once if another
        change arrives.
      </p>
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
