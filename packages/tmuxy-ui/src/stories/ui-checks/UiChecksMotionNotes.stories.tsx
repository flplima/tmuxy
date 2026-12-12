/**
 * The `Notes on pane motion` section of the `Every motion` page, in a
 * story: the stack look drawn whole, one, three and five rows folded, for
 * the probe's eye and axe.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { MotionNotes } from './MotionNotes';

const meta: Meta = {
  title: 'UI checks/Motion notes',
  render: () => (
    <div style={{ background: '#fff', color: '#111', padding: 16, font: '14px sans-serif' }}>
      <MotionNotes />
    </div>
  ),
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

/** Every stack look drawn with a size, its folded rows as many as it says. */
export const Notes: Story = {
  play: async ({ canvasElement }) => {
    const looks = () => [...canvasElement.querySelectorAll<HTMLElement>('[data-fold]')];
    await waitFor(() => expect(looks().map((l) => l.dataset.fold)).toEqual(['1', '3', '5']), {
      timeout: 10000,
    });
    for (const look of looks()) {
      const box = look.getBoundingClientRect();
      expect(box.width * box.height, `the ${look.dataset.fold}-row look is drawn`).toBeGreaterThan(
        0,
      );
    }
  },
};
