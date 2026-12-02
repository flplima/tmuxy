import { siblingShift, type useReorderDrag } from './useReorderDrag';
import type { TmuxWindow } from '../domain/client';
import { InlineRename } from './InlineRename';
import type { WindowId } from '../domain/ids';
import { tabIcon } from './paneTabDisplay';
import { TabItems, type TabScope } from './bars/TabArea';
import { useAppSelector } from '../machines/appHooks';
import { selectKeyBindings } from '../machines/selectors/ui';
import { type PaneStateName } from '../domain/paneState';
import type { AppMachineEvent } from '../machines/types/events';
import type { selectTabDrop } from '../machines/selectors/layout';

interface WindowTabItemProps {
  window: TmuxWindow;
  idx: number;
  visibleWindowsLength: number;
  previewId: string | null;
  renamingId: WindowId | null;
  tabStates: Map<string, PaneStateName>;
  tabDrop: ReturnType<typeof selectTabDrop>;
  reorder: ReturnType<typeof useReorderDrag>;
  handlePointerDown: (e: React.PointerEvent<HTMLSpanElement>, index: number) => void;
  handlePointerUp: (e: React.PointerEvent<HTMLSpanElement>) => void;
  handleTabEnter: (e: React.PointerEvent<HTMLSpanElement>, windowId: WindowId) => void;
  handleWindowClick: (window: TmuxWindow) => void;
  handleContextMenu: (e: React.MouseEvent, windowId: WindowId) => void;
  send: (event: AppMachineEvent) => void;
}

export function WindowTabItem({
  window,
  idx,
  visibleWindowsLength,
  previewId,
  renamingId,
  tabStates,
  tabDrop,
  reorder,
  handlePointerDown,
  handlePointerUp,
  handleTabEnter,
  handleWindowClick,
  handleContextMenu,
  send,
}: WindowTabItemProps) {
  const keybindings = useAppSelector(selectKeyBindings);
  const { dragging, dropMarkerAt } = reorder;
  const visualIndex = idx + 1;
  const { icon, label } = tabIcon(window.name, visualIndex);
  const scope: TabScope = {
    window,
    position: visualIndex,
    icon,
    state: tabStates.get(window.id) ?? 'idle',
    keybindings,
  };
  const isDragged = dragging?.windowId === window.id;
  const shift = dragging && !isDragged ? siblingShift(dragging, idx) : 0;
  const style = isDragged
    ? { transform: `translateX(${dragging!.dx}px)` }
    : dragging
      ? { transform: `translateX(${shift * dragging.size}px)` }
      : undefined;
  const className = [
    'tab-name',
    window.active ? 'tab-name-active' : '',
    previewId === window.id ? 'is-previewing' : '',
    isDragged ? 'is-dragging' : '',
    dragging && !isDragged ? 'is-making-way' : '',
    tabDrop?.kind === 'tab' && tabDrop.windowId === window.id ? 'is-pane-drop-target' : '',
    dropMarkerAt === idx ? 'is-drop-before' : '',
    dropMarkerAt === visibleWindowsLength && idx === visibleWindowsLength - 1
      ? 'is-drop-after'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <span
      data-window-id={window.id}
      className={className}
      style={style}
      onPointerDown={(e) => handlePointerDown(e, idx)}
      onPointerMove={reorder.handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={reorder.handlePointerCancel}
      onPointerEnter={(e) => handleTabEnter(e, window.id)}
      onClick={() => handleWindowClick(window)}
      onContextMenu={(e) => handleContextMenu(e, window.id)}
      role="tab"
      aria-selected={window.active}
      aria-label={`Tab ${visualIndex}: ${window.name}${window.active ? ' (active)' : ''}`}
    >
      {renamingId === window.id ? (
        <InlineRename
          className="tab-name-input"
          value={window.name}
          ariaLabel={`Rename tab ${visualIndex}`}
          onCommit={(name) => send({ type: 'RENAME_TAB_COMMIT', windowId: window.id, name })}
          onCancel={() => send({ type: 'RENAME_TAB_COMMIT', windowId: window.id, name: null })}
        />
      ) : (
        <>
          <TabItems area="tab.left" scope={scope} />
          <span className="tab-name-label">{label}</span>
        </>
      )}
      <TabItems area="tab.right" scope={scope} />
    </span>
  );
}
