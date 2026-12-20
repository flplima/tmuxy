/**
 * Send-approval overlay command block: long single-line and multi-line commands
 * wrap without horizontal overflow, scroll via keyboard without stealing input
 * from text prompts or other panes, and copy the exact command text.
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../machines/appContexts';
import { createKeyboardActor } from '../../machines/actors/keyboardActor';
import { startApp } from '../../test/app';
import { modelPane, modelWindow } from '../../test/model';
import { pid, wid } from '../../test/wire';
import { fakeClipboardApi, fakeCopyCommand, settle } from '../../test/clipboard';
import { encodeBase64Text } from '../../domain/base64';
import * as mobileKeyboard from '../../infra/dom/mobileKeyboard';
import { AskOverlay } from '../AskOverlay';

const W1 = wid('@1');
const P1 = pid('%1');
const P2 = pid('%2');

const HERE = dirname(fileURLToPath(import.meta.url));
const ASK_CSS = readFileSync(resolve(HERE, '../AskOverlay.css'), 'utf8');

function encodeAsk(payload: object): string {
  return encodeBase64Text(JSON.stringify(payload));
}

function setOverflowMetrics(
  el: HTMLElement,
  { scrollHeight, clientHeight }: { scrollHeight: number; clientHeight: number },
) {
  Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true });
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  vi.spyOn(mobileKeyboard, 'touchIsPrimary').mockReturnValue(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mountOverlay(
  panes: ReturnType<typeof modelPane>[],
  activePaneId = P1,
  withKeyboard = true,
) {
  const actor = startApp({
    context: {
      windows: [modelWindow(W1, 0, { name: 'one', active: true })],
      panes,
      activeWindowId: W1,
      activePaneId,
      appFocused: true,
    },
    ...(withKeyboard ? { actors: { keyboardActor: createKeyboardActor() } } : {}),
  });
  const view = render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        {panes.map((pane) => (
          <AskOverlay key={pane.tmuxId} paneId={pane.tmuxId} />
        ))}
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
  return { actor, view };
}

describe('AskOverlay command block', () => {
  it('wraps long single-line and multi-line commands without cluttering short ones', () => {
    // Pin the wrapping rules in AskOverlay.css so a revert to `white-space: pre`
    // is caught immediately alongside the rendered command block structure.
    const blockRule = ASK_CSS.slice(
      ASK_CSS.indexOf('.ask-overlay-command-block {'),
      ASK_CSS.indexOf('}', ASK_CSS.indexOf('.ask-overlay-command-block {')),
    );
    expect(blockRule).toMatch(/white-space:\s*pre-wrap;/);
    expect(blockRule).toMatch(/overflow-wrap:\s*anywhere;/);
    expect(blockRule).toMatch(/overflow-x:\s*hidden;/);
    expect(blockRule).toMatch(/overflow-y:\s*auto;/);

    const longLine = `curl -sS https://example.com/${'segment-'.repeat(12)}artifact.tar.gz`;
    const multiline = 'cd packages/tmuxy-ui\nnpm run build\nnpm test';

    const { view: shortView } = mountOverlay(
      [
        modelPane(P1, W1, {
          active: true,
          paneAsk: encodeAsk({ token: 't1', caller: 'claude', keys: ['npm test', 'Enter'] }),
        }),
      ],
      P1,
      false,
    );
    expect(shortView.container.querySelector('.ask-overlay-command-block')).toBeNull();
    expect(shortView.container.querySelector('[data-ask-copy]')).toBeNull();
    shortView.unmount();

    const { view: longView } = mountOverlay(
      [
        modelPane(P1, W1, {
          active: true,
          paneAsk: encodeAsk({ token: 't2', caller: 'claude', keys: [longLine, 'Enter'] }),
        }),
      ],
      P1,
      false,
    );
    expect(longView.container.querySelector('.ask-overlay-command-block')?.textContent).toBe(
      longLine,
    );
    expect(longView.container.querySelector('.ask-overlay-command-meta')?.textContent).toContain(
      `${[...longLine].length} chars`,
    );
    expect(longView.container.querySelector('[data-ask-copy]')?.textContent).toBe('Copy');
    longView.unmount();

    const { view: multiView } = mountOverlay(
      [
        modelPane(P1, W1, {
          active: true,
          paneAsk: encodeAsk({
            token: 't3',
            caller: 'claude',
            keys: ['cd packages/tmuxy-ui', 'Enter', 'npm run build', 'Enter', 'npm test', 'Enter'],
          }),
        }),
      ],
      P1,
      false,
    );
    expect(multiView.container.querySelector('.ask-overlay-command-block')?.textContent).toBe(
      multiline,
    );
    expect(multiView.container.querySelector('.ask-overlay-command-meta')?.textContent).toContain(
      '3 lines',
    );
    multiView.unmount();
  });

  it('scrolls overflowing commands with keyboard without stealing text-prompt typing or unfocused panes', () => {
    const longKeys = Array.from({ length: 12 }, (_, i) => [`echo step-${i + 1}`, 'Enter']).flat();
    const { view } = mountOverlay([
      modelPane(P1, W1, {
        active: true,
        paneAsk: encodeAsk({ token: 't-scroll', caller: 'claude', keys: longKeys }),
      }),
    ]);

    const overlay = view.container.querySelector<HTMLElement>('[data-pane-ask="%1"]')!;
    const block = view.container.querySelector<HTMLPreElement>('.ask-overlay-command-block')!;
    setOverflowMetrics(block, { scrollHeight: 400, clientHeight: 160 });

    const press = (key: string, target: HTMLElement = document.body) =>
      fireEvent.keyDown(target, { key });

    // j / k and PageDown / PageUp scroll without moving Yes/No highlight.
    press('j');
    expect(block.scrollTop).toBe(40);
    expect(overlay.getAttribute('data-ask-selected')).toBe('yes');

    press('PageDown');
    expect(block.scrollTop).toBe(180);
    expect(overlay.getAttribute('data-ask-selected')).toBe('yes');

    press('k');
    expect(block.scrollTop).toBe(140);

    press('PageUp');
    expect(block.scrollTop).toBe(0);

    // ArrowDown scrolls until bottom, then moves highlight to No; ArrowUp moves back to Yes first, then scrolls up.
    press('ArrowDown');
    expect(block.scrollTop).toBe(40);
    expect(overlay.getAttribute('data-ask-selected')).toBe('yes');

    block.scrollTop = 240;
    press('ArrowDown');
    expect(overlay.getAttribute('data-ask-selected')).toBe('no');

    press('ArrowUp');
    expect(overlay.getAttribute('data-ask-selected')).toBe('yes');
    expect(block.scrollTop).toBe(240);

    press('ArrowUp');
    expect(block.scrollTop).toBe(200);
    view.unmount();

    // A text-prompt overlay in the active pane keeps every keystroke in its input,
    // even while another pane shows an overflowing send approval.
    const { view: twoPaneView } = mountOverlay(
      [
        modelPane(P1, W1, {
          active: false,
          paneAsk: encodeAsk({ token: 't-other', caller: 'claude', keys: longKeys }),
        }),
        modelPane(P2, W1, {
          active: true,
          paneAsk: encodeAsk({
            token: 't-text',
            kind: 'question',
            caller: 'claude',
            question: 'Release tag?',
            text: true,
          }),
        }),
      ],
      P2,
    );
    const otherBlock = twoPaneView.container.querySelector<HTMLPreElement>(
      '[data-pane-ask="%1"] .ask-overlay-command-block',
    )!;
    const textInput = twoPaneView.container.querySelector<HTMLInputElement>('[data-ask-text]')!;
    setOverflowMetrics(otherBlock, { scrollHeight: 400, clientHeight: 160 });

    textInput.focus();
    for (const key of ['j', 'k', 'ArrowDown', 'PageDown']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      textInput.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(otherBlock.scrollTop).toBe(0);
    twoPaneView.unmount();
  });

  it('copies the exact command text and shows Copied feedback only when clipboard accepts it', async () => {
    const commandKeys = [
      'export TOKEN="abc,def"',
      'Enter',
      'curl -sS https://example.com/very-long-command-line-payload-for-copy-verification',
      'Enter',
    ];
    const expectedText =
      'export TOKEN="abc,def"\ncurl -sS https://example.com/very-long-command-line-payload-for-copy-verification';

    const copyCmd = fakeCopyCommand();
    try {
      const { view } = mountOverlay(
        [
          modelPane(P1, W1, {
            active: true,
            paneAsk: encodeAsk({ token: 't-copy', caller: 'claude', keys: commandKeys }),
          }),
        ],
        P1,
        false,
      );
      const copyBtn = view.container.querySelector<HTMLButtonElement>('[data-ask-copy]')!;

      vi.useFakeTimers();
      await act(async () => {
        fireEvent.click(copyBtn);
        await Promise.resolve();
      });
      expect(copyCmd.copied).toEqual([expectedText]);
      expect(copyBtn.textContent).toBe('Copied');

      act(() => {
        vi.advanceTimersByTime(1600);
      });
      expect(copyBtn.textContent).toBe('Copy');

      // Refused clipboard write must not falsely report Copied.
      vi.useRealTimers();
      copyCmd.refuse();
      fakeClipboardApi(undefined);
      fireEvent.click(copyBtn);
      await settle();
      expect(copyBtn.textContent).toBe('Copy');
      view.unmount();
    } finally {
      copyCmd.restore();
    }
  });
});
