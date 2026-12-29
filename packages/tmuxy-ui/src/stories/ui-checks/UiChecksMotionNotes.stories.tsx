/**
 * The `Notes on pane motion` section of the `Every motion` page, in a
 * story, for the probe's eye and axe.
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

/** Every note is on screen as wide as its text needs, none cut off by the page. */
export const Notes: Story = {
  play: async ({ canvas }) => {
    const notes = await canvas.findAllByRole('listitem');
    await waitFor(() => {
      for (const note of notes) {
        const { width, height, left, right } = note.getBoundingClientRect();
        const name = note.querySelector('strong')?.textContent;
        expect(width * height, `the note on ${name} is drawn`).toBeGreaterThan(0);
        expect(left >= 0 && right <= window.innerWidth, `${name} is inside the page`).toBe(true);
      }
    });
  },
};
