/**
 * Shared question body primitives used by both the in-pane `AskOverlay`
 * (desktop and landscape phone) and `PhoneAskSheet` (portrait phone bottom
 * sheet). Keeps answer dispatch, keyboard command scrolling, copy feedback,
 * and text submission identical across both surfaces.
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useAppSend, useAppSelector } from '../machines/appHooks';
import {
  SEND_ANSWERS,
  callerText,
  sentText,
  sentTextIsLong,
  type QuestionAsk,
  type QuestionReply,
  type SendAsk,
} from '../domain/paneAsk';
import { QUESTION_LIMITS } from '../domain/tmuxyConstants.gen';
import { selectPaneHoldsKeyboard } from '../machines/selectors/keyboard';
import { isRealFormControl } from '../machines/actors/keyboard/keyFormatting';
import { copyAndSay } from '../infra/clipboard';
import { focusKeyboardInput, touchIsPrimary } from '../infra/dom/mobileKeyboard';
import type { PaneId } from '../domain/ids';
import './AskOverlay.css';

const SEND_LABELS = ['Yes', 'No'];
const COMMAND_LINE_SCROLL_PX = 40;
const COPIED_FEEDBACK_MS = 1500;

interface ChoicesProps {
  paneId: PaneId;
  labels: readonly string[];
  /** What each button's `data-ask-choice` says: the send's answer, or a choice's place. */
  ids: readonly string[];
  selected: number;
  /** Real Tab stops (a question's), or none (a send's, whose pane keeps the keys). */
  focusable: boolean;
  onPick: (index: number) => void;
}

function AskChoices({ paneId, labels, ids, selected, focusable, onPick }: ChoicesProps) {
  const send = useAppSend();
  return (
    <div className="ask-overlay-choices">
      {labels.map((label, index) => (
        <button
          key={ids[index]}
          type="button"
          className={`ask-overlay-choice ${selected === index ? 'ask-overlay-choice-selected' : ''}`}
          data-ask-choice={ids[index]}
          aria-pressed={selected === index}
          tabIndex={focusable ? 0 : -1}
          onMouseEnter={() => send({ type: 'MOVE_ASK_SELECTION', paneId, to: index })}
          onClick={() => onPick(index)}
        >
          <span className="ask-overlay-choice-number">{index + 1}.</span>
          {label}
        </button>
      ))}
    </div>
  );
}

function commandMetaText(text: string, overflows: boolean, touch: boolean): string {
  const lines = text.split('\n').length;
  const chars = [...text].length;
  const parts: string[] = [];
  if (lines > 1) parts.push(`${lines} lines`);
  parts.push(`${chars} ${chars === 1 ? 'char' : 'chars'}`);
  if (overflows && !touch) parts.push('j/k scroll');
  return parts.join(' · ');
}

function shouldIgnoreScrollEvent(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return true;
  const target = event.target as HTMLElement | null;
  return isRealFormControl(target) || Boolean(target?.isContentEditable);
}

function commandScrollDelta(
  key: string,
  clientHeight: number,
  scrollTop: number,
  maxScroll: number,
  selected: number,
): number | null {
  const pageStep = Math.max(COMMAND_LINE_SCROLL_PX, clientHeight - 20);
  switch (key) {
    case 'j':
      return COMMAND_LINE_SCROLL_PX;
    case 'k':
      return -COMMAND_LINE_SCROLL_PX;
    case 'PageDown':
      return pageStep;
    case 'PageUp':
      return -pageStep;
    case 'ArrowDown':
      return scrollTop < maxScroll - 1 ? COMMAND_LINE_SCROLL_PX : null;
    case 'ArrowUp':
      return selected === 0 && scrollTop > 0 ? -COMMAND_LINE_SCROLL_PX : null;
    default:
      return null;
  }
}

function useCommandBlockScroll(
  blockRef: RefObject<HTMLPreElement | null>,
  paneId: PaneId,
  text: string,
  selected: number,
  syncScroll: () => void,
) {
  const holds = useAppSelector((context) => selectPaneHoldsKeyboard(context, paneId));
  const modalOpen = useAppSelector(
    (context) => context.palette !== null || context.pendingClose !== null || context.keysViewOpen,
  );

  useEffect(() => {
    const el = blockRef.current;
    if (!el) return;
    el.scrollTop = 0;
    syncScroll();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncScroll);
    observer.observe(el);
    return () => observer.disconnect();
  }, [blockRef, text, syncScroll]);

  useEffect(() => {
    if (!holds || modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (shouldIgnoreScrollEvent(event)) return;
      const el = blockRef.current;
      if (!el) return;
      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll <= 1) return;
      const delta = commandScrollDelta(
        event.key,
        el.clientHeight,
        el.scrollTop,
        maxScroll,
        selected,
      );
      if (delta === null) return;
      event.preventDefault();
      event.stopPropagation();
      el.scrollTop = Math.min(maxScroll, Math.max(0, el.scrollTop + delta));
      syncScroll();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [blockRef, holds, modalOpen, selected, syncScroll]);
}

function SendCommandBlock({
  paneId,
  text,
  selected,
  touch = false,
}: {
  paneId: PaneId;
  text: string;
  selected: number;
  touch?: boolean;
}) {
  const send = useAppSend();
  const blockRef = useRef<HTMLPreElement>(null);
  const copiedTimer = useRef<number | null>(null);
  const mounted = useRef(true);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [scrollState, setScrollState] = useState({ overflows: false, moreBelow: false });
  const copied = copiedText === text;

  const syncScroll = useCallback(() => {
    const el = blockRef.current;
    if (!el) return;
    const overflows = el.scrollHeight > el.clientHeight + 1;
    const moreBelow = overflows && el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setScrollState((prev) =>
      prev.overflows === overflows && prev.moreBelow === moreBelow
        ? prev
        : { overflows, moreBelow },
    );
  }, []);

  useCommandBlockScroll(blockRef, paneId, text, selected, syncScroll);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (copiedTimer.current !== null) {
        window.clearTimeout(copiedTimer.current);
        copiedTimer.current = null;
      }
    };
  }, []);

  const handleCopy = () => {
    void copyAndSay(text, paneId, (notice) => send({ type: 'NOTIFY', ...notice })).then((ok) => {
      if (!ok || !mounted.current) return;
      setCopiedText(text);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => {
        copiedTimer.current = null;
        if (mounted.current) setCopiedText(null);
      }, COPIED_FEEDBACK_MS);
    });
  };

  return (
    <div
      className="ask-overlay-command-wrap"
      data-scrollable={scrollState.overflows ? 'true' : undefined}
      data-more-below={scrollState.moreBelow ? 'true' : undefined}
    >
      <div className="ask-overlay-command-bar">
        <span className="ask-overlay-command-meta">
          {commandMetaText(text, scrollState.overflows, touch)}
        </span>
        <button
          type="button"
          className={`ask-overlay-copy ${copied ? 'ask-overlay-copy-done' : ''}`}
          data-ask-copy
          aria-label="Copy command"
          tabIndex={-1}
          onClick={handleCopy}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre ref={blockRef} className="ask-overlay-command-block" onScroll={syncScroll}>
        {text}
      </pre>
    </div>
  );
}

interface TextFieldProps {
  paneId: PaneId;
  label: string;
  onReply: (reply: QuestionReply) => void;
}

/**
 * One line and Submit. The field is a real form control, so the keyboard
 * actor leaves what is typed in it alone; it takes the focus whenever its
 * pane holds the keyboard (not on a phone, where only a tap brings the
 * keyboard up), and gives it back to the pane once answered.
 */
function AskTextField({ paneId, label, onReply }: TextFieldProps) {
  const send = useAppSend();
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const holds = useAppSelector((context) => selectPaneHoldsKeyboard(context, paneId));
  useEffect(() => {
    if (holds && !touchIsPrimary()) field.current?.focus();
  }, [holds]);
  const answer = (reply: QuestionReply) => {
    onReply(reply);
    if (document.activeElement === field.current && !touchIsPrimary()) focusKeyboardInput(paneId);
  };
  return (
    <form
      className="ask-overlay-form"
      onSubmit={(e) => {
        e.preventDefault();
        answer({ text: value });
      }}
    >
      <input
        ref={field}
        className="ask-overlay-input"
        data-ask-text
        aria-label={label}
        value={value}
        maxLength={QUESTION_LIMITS.answerChars}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          answer('dismiss');
        }}
        // A press here is the field's: it takes the focus, and the pane
        // under it starts no selection of its own.
        onMouseDown={(e) => {
          e.stopPropagation();
          send({ type: 'SELECT_PANE', paneId });
        }}
      />
      <button type="submit" className="ask-overlay-choice ask-overlay-submit" data-ask-submit>
        Submit
      </button>
    </form>
  );
}

function SendQuestionBody({
  paneId,
  ask,
  selected,
  touch = false,
}: {
  paneId: PaneId;
  ask: SendAsk;
  selected: number;
  touch?: boolean;
}) {
  const send = useAppSend();
  const text = sentText(ask.keys);
  const caller = <code className="ask-overlay-caller">{callerText(ask.caller)}</code>;
  return (
    <>
      {sentTextIsLong(text) ? (
        <>
          <p className="ask-overlay-question">{caller} wants to send:</p>
          <SendCommandBlock paneId={paneId} text={text} selected={selected} touch={touch} />
          <p className="ask-overlay-question">Allow?</p>
        </>
      ) : (
        <p className="ask-overlay-question">
          {caller} wants to send <code className="ask-overlay-command">{text}</code>.
          <br />
          Allow?
        </p>
      )}
      <AskChoices
        paneId={paneId}
        labels={SEND_LABELS}
        ids={SEND_ANSWERS}
        selected={selected}
        focusable={false}
        onPick={(index) => send({ type: 'ANSWER_ASK', paneId, answer: SEND_ANSWERS[index] })}
      />
    </>
  );
}

function PaneQuestionBody({
  paneId,
  ask,
  selected,
  touch = false,
}: {
  paneId: PaneId;
  ask: QuestionAsk;
  selected: number;
  touch?: boolean;
}) {
  const send = useAppSend();
  const reply = (answer: QuestionReply) => send({ type: 'ANSWER_QUESTION', paneId, reply: answer });
  return (
    <>
      <p className="ask-overlay-question">
        <code className="ask-overlay-caller">{callerText(ask.caller)}</code> asks:
      </p>
      <p className="ask-overlay-prompt">{ask.question}</p>
      {ask.text ? (
        <AskTextField paneId={paneId} label={ask.question} onReply={reply} />
      ) : (
        <AskChoices
          paneId={paneId}
          labels={ask.choices}
          ids={ask.choices.map((_, index) => String(index))}
          selected={selected}
          focusable
          onPick={(index) => reply({ choice: index })}
        />
      )}
      {/* Escape's twin, for a finger: dismissing is an answer of its own (exit 1). */}
      <button
        type="button"
        className="ask-overlay-dismiss"
        data-ask-dismiss
        onClick={() => reply('dismiss')}
      >
        {touch ? 'Dismiss' : 'esc · dismiss'}
      </button>
    </>
  );
}

export interface AskBodyProps {
  paneId: PaneId;
  ask: SendAsk | QuestionAsk;
  selected: number;
  touch?: boolean;
}

export function AskBody({ paneId, ask, selected, touch = false }: AskBodyProps) {
  return ask.kind === 'send' ? (
    <SendQuestionBody paneId={paneId} ask={ask} selected={selected} touch={touch} />
  ) : (
    <PaneQuestionBody paneId={paneId} ask={ask} selected={selected} touch={touch} />
  );
}
