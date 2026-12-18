/**
 * The session list on the overlay shown once the last pane has closed: with
 * no other session to go to, it says so, rather than that none matches an
 * empty filter.
 */

import { describe, expect, it } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../machines/appContexts';
import { startApp } from '../../test/app';
import { SessionList } from '../SessionList';

function mount(sessions: string[]) {
  const actor = startApp({
    context: {
      sessionName: 'demo',
      sessionEnded: true,
      sessions: sessions.map((sessionName) => ({ sessionName, windows: [], panes: [] })),
    },
    // The overlay is up once the session has gone: no connection.
    connected: false,
  });
  return render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        <SessionList />
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
}

const empty = (view: ReturnType<typeof mount>) =>
  view.container.querySelector('.session-picker-empty')?.textContent ?? null;

describe('the session list after the last pane closed', () => {
  it('says there are no other sessions when the filter is empty', () => {
    const view = mount([]);
    expect(empty(view)).toBe('No other sessions');
  });

  it('names the filter when other sessions exist and none matches it', () => {
    const view = mount(['demo', 'work']);
    expect(empty(view)).toBeNull();
    fireEvent.change(view.getByRole('combobox'), { target: { value: 'zzqx' } });
    expect(empty(view)).toBe('No session matches “zzqx”');
  });
});
