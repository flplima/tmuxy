/**
 * What a preview page keeps (`tmuxy.keep`, its scroll) is held per pane, for
 * the file it was kept for, and goes with the pane or its preview tag.
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { pid, wid } from '../../../test/wire';
import { modelPane, modelUpdate, modelWindow } from '../../../test/model';
import { startApp } from '../../../test/app';
import type { TmuxPane } from '../../../domain/client';

const ONE = wid('@1');
const TWO = wid('@2');
const page = (
  id: string,
  windowId = ONE,
  paneWidget: string | null = 'preview',
  groupId: TmuxPane['groupId'] = null,
) => modelPane(pid(id), windowId, { height: 23, y: 1, active: true, paneWidget, groupId });

const showing = (activeId: typeof ONE, panes: TmuxPane[]) =>
  modelUpdate(
    panes,
    [
      modelWindow(ONE, 0, { name: 'a', active: activeId === ONE }),
      modelWindow(TWO, 1, { name: 'b', active: activeId === TWO }),
    ],
    { paneId: activeId === ONE ? pid('%1') : pid('%2'), windowId: activeId },
  );

const connected = (panes: TmuxPane[]) => {
  const actor = startApp();
  actor.send(showing(ONE, panes));
  return actor;
};
/** Longer than a pane being swapped into a group may be missing from the list. */
const GONE_FOR_GOOD_MS = 3000;
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

const views = (actor: ReturnType<typeof connected>) => actor.getSnapshot().context.previewViews;

describe('a preview page view held by the app', () => {
  it('stores a kept value and a scroll position, each leaving the other alone', () => {
    const actor = connected([page('%1')]);
    actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid('%1'), file: 'a.html', view: '{"tab":2}' });
    actor.send({
      type: 'KEEP_PREVIEW_VIEW',
      paneId: pid('%1'),
      file: 'a.html',
      scroll: { x: 0, y: 40 },
    });
    expect(views(actor)[pid('%1')]).toEqual({
      file: 'a.html',
      scroll: { x: 0, y: 40 },
      view: '{"tab":2}',
    });
  });

  it('ignores a pane that is not a preview, or not listed', () => {
    const actor = connected([page('%1', ONE, null)]);
    actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid('%1'), file: 'a.html', view: '1' });
    actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid('%9'), file: 'a.html', view: '1' });
    expect(views(actor)).toEqual({});
  });

  it('replaces the entry when the pane shows another file', () => {
    const actor = connected([page('%1')]);
    actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid('%1'), file: 'a.html', view: '1' });
    actor.send({
      type: 'KEEP_PREVIEW_VIEW',
      paneId: pid('%1'),
      file: 'b.html',
      scroll: { x: 0, y: 5 },
    });
    expect(views(actor)[pid('%1')]).toEqual({ file: 'b.html', scroll: { x: 0, y: 5 }, view: null });
  });

  it('drops the entry when the pane closes or its preview tag goes', () => {
    const actor = connected([page('%1'), page('%3')]);
    for (const id of ['%1', '%3'])
      actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid(id), file: 'a.html', view: '1' });
    actor.send(showing(ONE, [page('%1', ONE, null)]));
    expect(Object.keys(views(actor))).toEqual(['%3']);
    vi.advanceTimersByTime(GONE_FOR_GOOD_MS);
    actor.send(showing(ONE, [page('%1', ONE, null)]));
    expect(views(actor)).toEqual({});
  });

  it('keeps the entry of a pane that no list holds while it is swapped into a group, and takes its last scroll', () => {
    const actor = connected([page('%1')]);
    actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid('%1'), file: 'a.html', view: '1' });
    actor.send(showing(ONE, [page('%4', ONE, null)]));
    // The page unmounts with its pane, and hands its scroll over then.
    actor.send({
      type: 'KEEP_PREVIEW_VIEW',
      paneId: pid('%1'),
      file: 'a.html',
      scroll: { x: 0, y: 400 },
    });
    vi.advanceTimersByTime(60);
    const group = 'g1' as TmuxPane['groupId'];
    actor.send(showing(ONE, [page('%4', ONE, null, group), page('%1', TWO, null, group)]));
    vi.advanceTimersByTime(GONE_FOR_GOOD_MS);
    actor.send(showing(ONE, [page('%1', ONE, 'preview', group), page('%4', TWO, null, group)]));
    expect(views(actor)[pid('%1')]).toEqual({
      file: 'a.html',
      scroll: { x: 0, y: 400 },
      view: '1',
    });
  });

  it('keeps the entry of a pane in another tab', () => {
    const panes = [page('%1'), page('%2', TWO)];
    const actor = connected(panes);
    actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid('%1'), file: 'a.html', view: '1' });
    actor.send(showing(TWO, panes));
    expect(views(actor)[pid('%1')]?.view).toBe('1');
  });

  it('keeps the entry of a hidden pane group member, which lists no widget tag out of sight', () => {
    const actor = connected([page('%1')]);
    actor.send({ type: 'KEEP_PREVIEW_VIEW', paneId: pid('%1'), file: 'a.html', view: '1' });
    actor.send(showing(ONE, [page('%1', ONE, null, 'g1' as TmuxPane['groupId'])]));
    expect(views(actor)[pid('%1')]?.view).toBe('1');
    actor.send({
      type: 'KEEP_PREVIEW_VIEW',
      paneId: pid('%1'),
      file: 'a.html',
      scroll: { x: 0, y: 9 },
    });
    expect(views(actor)[pid('%1')]?.scroll).toEqual({ x: 0, y: 9 });
  });
});

describe('the methods a preview page declares, held by the app', () => {
  const reset = { name: 'reset', title: 'Reset board', args: [] } as const;
  const methodsOf = (actor: ReturnType<typeof connected>) =>
    actor.getSnapshot().context.previewMethods;

  it('stores them by pane, and a page with none holds none', () => {
    const actor = connected([page('%1')]);
    actor.send({ type: 'SET_PREVIEW_METHODS', paneId: pid('%1'), methods: [reset] });
    expect(methodsOf(actor)[pid('%1')]).toEqual([reset]);
    actor.send({ type: 'SET_PREVIEW_METHODS', paneId: pid('%1'), methods: [] });
    expect(methodsOf(actor)).toEqual({});
  });

  it('drops them when the pane closes or its preview tag goes, and keeps a hidden member', () => {
    const actor = connected([page('%1'), page('%3')]);
    for (const id of ['%1', '%3'])
      actor.send({ type: 'SET_PREVIEW_METHODS', paneId: pid(id), methods: [reset] });
    actor.send(showing(ONE, [page('%1', ONE, null, 'g1' as TmuxPane['groupId'])]));
    expect(Object.keys(methodsOf(actor))).toEqual(['%1', '%3']);
    vi.advanceTimersByTime(GONE_FOR_GOOD_MS);
    actor.send(showing(ONE, [page('%1', ONE, null, 'g1' as TmuxPane['groupId'])]));
    expect(Object.keys(methodsOf(actor))).toEqual(['%1']);
    actor.send(showing(ONE, [page('%1', ONE, null)]));
    expect(methodsOf(actor)).toEqual({});
  });
});
