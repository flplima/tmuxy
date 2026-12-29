/**
 * Portrait phone pane questions render inside `PhoneBottomView` with thumb-sized
 * buttons and readable text instead of cramped inside the shrunk terminal pane,
 * restore the user's previous bottom-sheet tab once answered, and fall back to
 * in-pane `AskOverlay` on desktop and landscape phones.
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../../machines/appContexts';
import { createTmuxStoreActor } from '../../../machines/actors/tmuxStoreActor';
import { makeTmuxStore } from '../../../infra/store/TmuxStore';
import { fakeTransport } from '../../../test/transport';
import { recorder, startApp } from '../../../test/app';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid, wirePane, wireSession, wireWindow } from '../../../test/wire';
import { decodeBase64Text, encodeBase64Text } from '../../../domain/base64';
import { TmuxOp } from '../../../domain/commands';
import { PHONE_MENU_VIEW, PHONE_TREE_VIEW } from '../../../domain/ui/phoneAreas';
import * as mobileKeyboard from '../../../infra/dom/mobileKeyboard';
import { AskOverlay } from '../../AskOverlay';
import { PhoneBottomView } from '../PhoneBottomView';

const W1 = wid('@1');
const P1 = pid('%1');
const P2 = pid('%2');

const HERE = dirname(fileURLToPath(import.meta.url));
const PHONE_ASK_CSS = readFileSync(resolve(HERE, '../PhoneAskSheet.css'), 'utf8');

function encodeAsk(payload: object): string {
  return encodeBase64Text(JSON.stringify(payload));
}

function cssRule(css: string, selector: string): string {
  const start = css.indexOf(selector);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

function mountPhoneSurface({
  panes,
  activePaneId = P1,
  phoneLayout = true,
  phoneLandscape = false,
  phoneBottomView = PHONE_MENU_VIEW,
}: {
  panes: ReturnType<typeof modelPane>[];
  activePaneId?: typeof P1;
  phoneLayout?: boolean;
  phoneLandscape?: boolean;
  phoneBottomView?: string;
}) {
  const tmux = recorder();
  const actor = startApp({
    context: {
      windows: [modelWindow(W1, 0, { name: 'one', active: true })],
      panes,
      activeWindowId: W1,
      activePaneId,
      appFocused: true,
      phoneLayout,
      phoneLandscape,
      phoneBottomView,
    },
    actors: {
      tmuxActor: tmux.logic,
      tmuxStoreActor: createTmuxStoreActor(makeTmuxStore(), fakeTransport().runtime),
    },
  });
  const view = render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        <div data-testid="pane-area">
          {panes.map((pane) => (
            <AskOverlay key={pane.tmuxId} paneId={pane.tmuxId} />
          ))}
        </div>
        {phoneLayout && !phoneLandscape && <PhoneBottomView />}
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
  return { actor, view, tmux };
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  vi.spyOn(mobileKeyboard, 'touchIsPrimary').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PhoneAskSheet in PhoneBottomView', () => {
  it('enforces thumb-friendly button heights and readable mobile typography in CSS', () => {
    const choiceRule = cssRule(PHONE_ASK_CSS, '.phone-ask .ask-overlay-choice {');
    const choiceMinHeight = Number(choiceRule.match(/min-height:\s*(\d+)px;/)?.[1]);
    expect(choiceMinHeight).toBeGreaterThanOrEqual(44);
    const choiceFont = Number(choiceRule.match(/font-size:\s*(\d+)px;/)?.[1]);
    expect(choiceFont).toBeGreaterThanOrEqual(14);

    const dismissRule = cssRule(PHONE_ASK_CSS, '.phone-ask .ask-overlay-dismiss {');
    const dismissMinHeight = Number(dismissRule.match(/min-height:\s*(\d+)px;/)?.[1]);
    expect(dismissMinHeight).toBeGreaterThanOrEqual(44);

    const promptRule = cssRule(PHONE_ASK_CSS, '.phone-ask .ask-overlay-prompt {');
    const promptFont = Number(promptRule.match(/font-size:\s*(\d+)px;/)?.[1]);
    expect(promptFont).toBeGreaterThanOrEqual(14);
    expect(promptRule).toMatch(/flex:\s*0 0 auto;/);
    const choicesRule = cssRule(PHONE_ASK_CSS, '.phone-ask .ask-overlay-choices {');
    expect(choicesRule).toMatch(/flex:\s*0 0 auto;/);

    const inputRule = cssRule(PHONE_ASK_CSS, '.phone-ask .ask-overlay-input {');
    const inputFont = Number(inputRule.match(/font-size:\s*(\d+)px;/)?.[1]);
    expect(inputFont).toBeGreaterThanOrEqual(16);
  });

  it('shows active pane choices in the phone bottom sheet and restores the previous tab on answer', () => {
    const pane = modelPane(P1, W1, {
      active: true,
      paneAsk: encodeAsk({
        token: 'tok-q1',
        kind: 'question',
        caller: 'claude',
        question: 'Deploy main to production?',
        choices: ['deploy', 'wait'],
      }),
    });
    const { actor, view, tmux } = mountPhoneSurface({
      panes: [pane],
      phoneBottomView: PHONE_MENU_VIEW,
    });

    const paneArea = view.getByTestId('pane-area');
    const bottom = view.getByTestId('phone-bottom');
    expect(paneArea.querySelector('[data-pane-ask="%1"]')).toBeNull();
    expect(bottom.getAttribute('data-view')).toBe('ask');
    expect(bottom.querySelector('.ask-overlay-prompt')?.textContent).toBe(
      'Deploy main to production?',
    );
    expect(bottom.querySelector('[data-ask-dismiss]')?.textContent).toBe('Dismiss');

    const choices = [...bottom.querySelectorAll<HTMLButtonElement>('[data-ask-choice]')];
    expect(choices.map((b) => b.textContent)).toEqual(['1.deploy', '2.wait']);

    fireEvent.click(choices[1]);
    expect(tmux.ops()).toContainEqual(
      TmuxOp.AnswerAsk({ paneId: P1, token: 'tok-q1', answer: 'choice:1' }),
    );

    // Once tmux clears `@tmuxy-ask`, the bottom sheet returns to the user's previous tab.
    act(() => {
      actor.send({
        type: 'TMUX_STATE_UPDATE',
        state: wireSession({
          active_window_id: W1,
          active_pane_id: P1,
          windows: [wireWindow({ id: W1, index: 0, name: 'one', active: true })],
          panes: [wirePane({ id: 1, tmux_id: P1, window_id: W1, active: true })],
        }),
      });
    });
    expect(bottom.getAttribute('data-view')).toBe('menu');
    expect(bottom.querySelector('[data-pane-ask="%1"]')).toBeNull();
    view.unmount();
  });

  it('supports text-input questions and send-command approvals inside the phone bottom sheet', () => {
    const textPane = modelPane(P1, W1, {
      active: true,
      paneAsk: encodeAsk({
        token: 'tok-txt',
        kind: 'question',
        caller: 'claude',
        question: 'Release branch name?',
        text: true,
      }),
    });
    const { view: textView, tmux: textTmux } = mountPhoneSurface({ panes: [textPane] });
    const textBottom = textView.getByTestId('phone-bottom');
    expect(textView.getByTestId('pane-area').querySelector('[data-pane-ask="%1"]')).toBeNull();
    const input = textBottom.querySelector<HTMLInputElement>('[data-ask-text]')!;
    fireEvent.change(input, { target: { value: 'release/2.0' } });
    fireEvent.submit(input.closest('form')!);
    const textOps = textTmux.ops();
    expect(textOps).toHaveLength(1);
    const replyOp = textOps[0];
    expect(replyOp._tag).toBe('AnswerAsk');
    if (replyOp._tag === 'AnswerAsk') {
      expect(replyOp.answer.startsWith('text:')).toBe(true);
      expect(decodeBase64Text(replyOp.answer.slice('text:'.length))).toBe('release/2.0');
    }
    textView.unmount();

    const longKeys = [
      'cd packages/tmuxy-ui',
      'Enter',
      'npm run build && npm test',
      'Enter',
      'echo done',
      'Enter',
    ];
    const sendPane = modelPane(P1, W1, {
      active: true,
      paneAsk: encodeAsk({ token: 'tok-send', caller: 'claude', keys: longKeys }),
    });
    const { view: sendView, tmux: sendTmux } = mountPhoneSurface({ panes: [sendPane] });
    const sendBottom = sendView.getByTestId('phone-bottom');
    expect(sendView.getByTestId('pane-area').querySelector('[data-pane-ask="%1"]')).toBeNull();
    expect(sendBottom.querySelector('.ask-overlay-command-block')?.textContent).toBe(
      'cd packages/tmuxy-ui\nnpm run build && npm test\necho done',
    );
    expect(sendBottom.querySelector('[data-ask-copy]')?.textContent).toBe('Copy');
    // Touch mode omits the desktop "j/k scroll" hint.
    expect(sendBottom.querySelector('.ask-overlay-command-meta')?.textContent).not.toContain('j/k');

    fireEvent.click(sendBottom.querySelector('[data-ask-choice="yes"]')!);
    expect(sendTmux.ops()).toContainEqual(
      TmuxOp.AnswerAsk({ paneId: P1, token: 'tok-send', answer: 'yes' }),
    );
    sendView.unmount();
  });

  it('keeps restore offers out of the bottom sheet and falls back to in-pane overlay on desktop, landscape, and inactive panes', () => {
    const offerPane = modelPane(P1, W1, {
      active: true,
      paneAsk: encodeAsk({ token: 'restore-1', kind: 'offer', command: 'claude --resume abc' }),
    });
    const { view: offerView } = mountPhoneSurface({
      panes: [offerPane],
      phoneBottomView: PHONE_TREE_VIEW,
    });
    expect(offerView.getByTestId('phone-bottom').getAttribute('data-view')).toBe('tree');
    offerView.unmount();

    const askPane = modelPane(P1, W1, {
      active: true,
      paneAsk: encodeAsk({ token: 'tok-land', caller: 'claude', keys: ['npm test', 'Enter'] }),
    });

    // Landscape phone has no bottom sheet: in-pane AskOverlay remains available.
    const { view: landView } = mountPhoneSurface({
      panes: [askPane],
      phoneLayout: true,
      phoneLandscape: true,
    });
    expect(landView.queryByTestId('phone-bottom')).toBeNull();
    expect(landView.getByTestId('pane-area').querySelector('[data-pane-ask="%1"]')).not.toBeNull();
    landView.unmount();

    // Desktop keeps in-pane AskOverlay unchanged.
    const { view: deskView } = mountPhoneSurface({
      panes: [askPane],
      phoneLayout: false,
      phoneLandscape: false,
    });
    expect(deskView.queryByTestId('phone-bottom')).toBeNull();
    expect(deskView.getByTestId('pane-area').querySelector('[data-pane-ask="%1"]')).not.toBeNull();
    deskView.unmount();

    // Inactive split pane on portrait phone keeps its in-pane AskOverlay until selected.
    const { view: splitView } = mountPhoneSurface({
      panes: [
        modelPane(P1, W1, { active: true }),
        modelPane(P2, W1, {
          active: false,
          paneAsk: encodeAsk({ token: 'tok-p2', caller: 'claude', keys: ['ls', 'Enter'] }),
        }),
      ],
      activePaneId: P1,
      phoneBottomView: PHONE_TREE_VIEW,
    });
    expect(splitView.getByTestId('phone-bottom').getAttribute('data-view')).toBe('tree');
    expect(splitView.getByTestId('pane-area').querySelector('[data-pane-ask="%2"]')).not.toBeNull();
    splitView.unmount();
  });
});
