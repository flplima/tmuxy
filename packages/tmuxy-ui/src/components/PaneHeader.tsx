import { useRef, useEffect, useState, useCallback } from 'react';
import {
  selectDraggedPaneId,
  selectGroupDrop,
  selectShiftJoinTarget,
  selectShiftLeave,
} from '../machines/selectors/layout';
import { selectPaneLifts } from '../machines/selectors/panesAndSidebars';
import { useAppSelector, useAppSend, usePane, usePaneGroup } from '../machines/appHooks';
import { PaneContextMenu } from './PaneContextMenu';
import { PaneTab, PaneTabGhost } from './PaneTab';
import { Tooltip } from './Tooltip';
import { selectKeyBindings } from '../machines/selectors/ui';
import { selectKeyboardElsewhere } from '../machines/selectors/keyboard';
import { PaneHeaderItems, type PaneHeaderScope } from './bars/PaneHeaderArea';
import { measureTabStrip } from '../machines/drag/tabStripDrop';
import { DRAG_THRESHOLD_PX, LONG_PRESS_MS } from '../domain/tabOverview';
import { isModelPaneId, type PaneId } from '../domain/ids';

/** px a finger may move before a long-press is taken for a scroll. */
const LONG_PRESS_MOVE_THRESHOLD = 10;

interface PaneHeaderProps {
  paneId: PaneId;
  titleOverride?: string;
  /** In a float, ✕ calls onFloatClose, and a minimize button calls onFloatMinimize. */
  isFloat?: boolean;
  /** In a float, whether it has the keyboard: its header is then the active one. */
  floatFocused?: boolean;
  onFloatClose?: () => void;
  onFloatMinimize?: () => void;
}

interface ContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  targetPaneId: PaneId | null;
}

/**
 * What a Shift drag shows in this pane's header: the pane dragged onto it, as
 * the tab it would become, and a parked member dragged out, whose tab stays
 * as an empty place while the ghost of its pane carries its face.
 */
function useShiftDragTabs(paneId: PaneId) {
  const joining = useAppSelector((c) =>
    selectShiftJoinTarget(c) === paneId
      ? (c.panes.find((p) => p.tmuxId === c.drag?.draggedPaneId) ?? null)
      : null,
  );
  const leavingId = useAppSelector(selectShiftLeave)?.paneId ?? null;
  return { joining, leavingId };
}

/**
 * Whether a header, or a member's tab in it, is the active one. A float is
 * never tmux's active pane (it lives in a window of its own): its header is
 * the active one while it has the keyboard. A tiled pane's is the active one
 * while it is tmux's active pane and the panes hold the keyboard, as its
 * outline is (`PaneLayout`): with a float, the dock or the tree holding it,
 * no tiled header looks active, so only one header on screen ever does.
 */
function headerActive(
  paneActive: boolean,
  keyboardElsewhere: boolean,
  isFloat?: boolean,
  floatFocused?: boolean,
): boolean {
  return isFloat ? Boolean(floatFocused) : paneActive && !keyboardElsewhere;
}

export function PaneHeader({
  paneId,
  titleOverride,
  isFloat,
  floatFocused,
  onFloatClose,
  onFloatMinimize,
}: PaneHeaderProps) {
  const send = useAppSend();
  const pane = usePane(paneId);
  const { groupPanes, activePaneId } = usePaneGroup(paneId);
  const groupDrop = useAppSelector(selectGroupDrop);
  const draggedPaneId = useAppSelector(selectDraggedPaneId);
  const lifts = useAppSelector((c) => selectPaneLifts(c, paneId));
  const { joining, leavingId } = useShiftDragTabs(paneId);
  const tabsRef = useRef<HTMLDivElement>(null);
  const pendingDragRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  // Opened from this header's menu or the pane content's: whichever header
  // draws that pane shows the field.
  const renamingPaneId = useAppSelector((c) => c.renamingPaneId);
  const keybindings = useAppSelector(selectKeyBindings);
  const keyboardElsewhere = useAppSelector(selectKeyboardElsewhere);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
    targetPaneId: null,
  });

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!tabsRef.current || !activePaneId) return;
    const selectedTab = tabsRef.current.querySelector('.pane-tab-selected');
    if (selectedTab) {
      selectedTab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [activePaneId]);

  const handleContextMenu = useCallback((e: React.MouseEvent, targetPaneId: PaneId) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      targetPaneId,
    });
  }, []);

  const handleMenuClick = useCallback(
    (e: React.MouseEvent, forPaneId?: PaneId) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const targetId = forPaneId ?? activePaneId ?? paneId;
      setContextMenu({
        visible: true,
        x: rect.left,
        y: rect.bottom + 2,
        targetPaneId: targetId,
      });
    },
    [activePaneId, paneId],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu((prev) => ({ ...prev, visible: false }));
  }, []);

  if (!pane) return null;

  const { tmuxId, inMode } = pane;
  const isActive = headerActive(pane.active, keyboardElsewhere, isFloat, floatFocused);

  const tabPanes = groupPanes && groupPanes.length > 0 ? groupPanes : [pane];
  const isGroup = tabPanes.length > 1;
  // With a join's ghost the header is shared out as a group's, one tab more.
  const tabbed = isGroup || joining !== null;
  const activeTabId = activePaneId ?? tmuxId;
  // A group shows one member at a time; "marked" belongs to that one.
  const shownPane = tabPanes.find((p) => p.tmuxId === activeTabId) ?? pane;

  const handleTabClick = (e: React.MouseEvent, clickedPaneId: PaneId) => {
    e.preventDefault();
    e.stopPropagation();
    send({ type: 'SELECT_PANE', paneId: clickedPaneId });
  };

  const handleClosePane = (e: React.MouseEvent, forPaneId?: PaneId) => {
    e.preventDefault();
    e.stopPropagation();
    // CLOSE_PANE goes through `pane-group close`, which can close a parked member.
    const targetId = forPaneId ?? activePaneId ?? tmuxId;
    send({ type: 'CLOSE_PANE', paneId: targetId });
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;

    e.preventDefault();
    e.stopPropagation();
    send({ type: 'ZOOM_PANE', paneId: tmuxId });
  };

  const memberUnder = (el: HTMLElement): PaneId => {
    const tab = isGroup ? el.closest<HTMLElement>('.pane-tab')?.dataset.paneTab : undefined;
    return isModelPaneId(tab) ? tab : tmuxId;
  };

  const dropMarkFor = (index: number): 'onto' | 'before' | 'after' | null => {
    if (!groupDrop) return null;
    if (groupDrop.kind === 'order') {
      if (!tabPanes.some((p) => p.tmuxId === groupDrop.paneId)) return null;
      return index === groupDrop.index && index !== groupDrop.from ? 'onto' : null;
    }
    if (groupDrop.anchorPaneId !== tmuxId) return null;
    if (index === groupDrop.index) return 'before';
    return index === tabPanes.length - 1 && groupDrop.index === tabPanes.length ? 'after' : null;
  };

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;

    // Pressing a pane's title bar takes the pane, as pressing its body does, so
    // moving or renaming it needs no click inside. A group's tabs keep their own handler.
    // A pane its layout lifts (a plugin layout's card) is taken on the click
    // alone: a layout that moves the pane in focus would have moved it, or
    // opened the card, by the time it is dragged.
    const takes = !target.closest('.pane-tab');
    if (takes && !lifts) {
      send({ type: 'SELECT_PANE', paneId: tmuxId });
    }
    if (isFloat) return;

    pendingDragRef.current = { x: e.clientX, y: e.clientY };
    // A group's tab drags the member it names, parked or not.
    const dragId = memberUnder(target);

    const startX = e.clientX;
    const startY = e.clientY;

    const handleMouseMove = (moveEvt: MouseEvent) => {
      if (!pendingDragRef.current) return;
      const dx = Math.abs(moveEvt.clientX - pendingDragRef.current.x);
      const dy = Math.abs(moveEvt.clientY - pendingDragRef.current.y);
      if (dx > DRAG_THRESHOLD_PX || dy > DRAG_THRESHOLD_PX) {
        pendingDragRef.current = null;
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        const containerEl = (moveEvt.target as HTMLElement).closest('.pane-layout');
        const containerRect = containerEl?.getBoundingClientRect();
        send({
          type: 'DRAG_START',
          paneId: dragId,
          startX,
          startY,
          containerLeft: containerRect?.left ?? 0,
          containerTop: containerRect?.top ?? 0,
          // Measured once, here: the strip cannot reflow during a drag, and
          // the machine's pointer listeners give it no element to ask.
          tabStrip: measureTabStrip(),
        });
      }
    };

    const handleMouseUp = () => {
      if (takes && lifts && pendingDragRef.current) send({ type: 'SELECT_PANE', paneId: tmuxId });
      pendingDragRef.current = null;
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    if (isFloat) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;

    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    touchStartRef.current = { x: startX, y: startY };

    // `currentTarget` is null once the handler returns.
    const headerEl = e.currentTarget as HTMLElement;
    const dragId = memberUnder(target);

    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      touchStartRef.current = null;

      const containerEl = headerEl.closest('.pane-layout');
      const containerRect = containerEl?.getBoundingClientRect();
      send({
        type: 'DRAG_START',
        paneId: dragId,
        startX,
        startY,
        containerLeft: containerRect?.left ?? 0,
        containerTop: containerRect?.top ?? 0,
        tabStrip: measureTabStrip(),
      });
    }, LONG_PRESS_MS);

    const handleTouchMove = (moveEvt: TouchEvent) => {
      if (!touchStartRef.current) {
        // The drag started: the drag machine's pointerTracker has it.
        document.removeEventListener('touchmove', handleTouchMove);
        document.removeEventListener('touchend', handleTouchEnd);
        document.removeEventListener('touchcancel', handleTouchEnd);
        return;
      }
      const t = moveEvt.touches[0];
      const dx = Math.abs(t.clientX - touchStartRef.current.x);
      const dy = Math.abs(t.clientY - touchStartRef.current.y);
      if (dx > LONG_PRESS_MOVE_THRESHOLD || dy > LONG_PRESS_MOVE_THRESHOLD) {
        // The user is scrolling.
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        touchStartRef.current = null;
        document.removeEventListener('touchmove', handleTouchMove);
        document.removeEventListener('touchend', handleTouchEnd);
        document.removeEventListener('touchcancel', handleTouchEnd);
      }
    };

    const handleTouchEnd = () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      touchStartRef.current = null;
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('touchcancel', handleTouchEnd);
    };

    document.addEventListener('touchmove', handleTouchMove, { passive: true });
    document.addEventListener('touchend', handleTouchEnd);
    document.addEventListener('touchcancel', handleTouchEnd);
  };

  const headerClass = `pane-header ${isActive ? 'pane-header-active' : ''} ${inMode ? 'pane-header-copy-mode' : ''}`;

  // A tab may hold no control of its own (ARIA), so a member's icon and ✕
  // are pointer targets hidden from assistive technology; the tab's context
  // menu carries the same actions.
  const controlsFor = (forPaneId: PaneId) => (
    <span className="pane-tab-controls" aria-hidden="true">
      <Tooltip label="Close pane">
        <span
          className="pane-header-close"
          onClick={(e) => {
            e.stopPropagation();
            // In a float only the shown member's ✕ closes the float; a parked
            // member's closes that member.
            if (isFloat && forPaneId === activeTabId) onFloatClose?.();
            else handleClosePane(e, forPaneId);
          }}
        >
          ✕
        </span>
      </Tooltip>
    </span>
  );

  const menuPaneId = contextMenu.visible ? contextMenu.targetPaneId : null;

  const itemScope: PaneHeaderScope = {
    pane,
    shownPane,
    grouped: tabbed,
    titleOverride,
    keybindings,
    onMenu: handleMenuClick,
    onClose: (e) => {
      e.stopPropagation();
      if (isFloat) onFloatClose?.();
      else handleClosePane(e);
    },
    ...(isFloat && onFloatMinimize ? { onMinimize: onFloatMinimize } : {}),
  };

  return (
    <div
      className={headerClass}
      onDoubleClick={handleDoubleClick}
      onMouseDown={handleHeaderMouseDown}
      onTouchStart={handleHeaderTouchStart}
      // Outside a member's tab the header is the shown pane's; a tab handles
      // (and stops) its own right-click.
      onContextMenu={(e) => handleContextMenu(e, activeTabId)}
    >
      <PaneHeaderItems area="pane-header.left" scope={itemScope} />
      {/* The tab list is the strip of titles alone: the icon button and ✕ beside
          it are buttons, which a tablist may not hold. */}
      <div
        className={`pane-tabs${tabbed ? ' pane-tabs-group' : ''}`}
        ref={tabsRef}
        role="tablist"
        aria-label="Pane tabs"
      >
        {tabPanes.map((tabPane, index) => {
          const isSelectedTab = tabPane.tmuxId === activeTabId;
          const isActivePane =
            headerActive(tabPane.active, keyboardElsewhere, isFloat, floatFocused) && isSelectedTab;

          return (
            <PaneTab
              key={tabPane.tmuxId}
              pane={tabPane}
              isSelectedTab={isSelectedTab}
              isActivePane={isActivePane}
              titleOverride={tabPane.tmuxId === paneId ? titleOverride : undefined}
              renaming={renamingPaneId === tabPane.tmuxId}
              onRenameEnd={(name) =>
                send({ type: 'RENAME_PANE_COMMIT', paneId: tabPane.tmuxId, title: name })
              }
              onClick={(e) => handleTabClick(e, tabPane.tmuxId)}
              onContextMenu={(e) => handleContextMenu(e, tabPane.tmuxId)}
              controls={tabbed ? controlsFor(tabPane.tmuxId) : null}
              onFaceClick={(e) => handleMenuClick(e, tabPane.tmuxId)}
              faceless={!tabbed}
              dropMark={joining ? null : dropMarkFor(index)}
              dragging={isGroup && draggedPaneId === tabPane.tmuxId}
              placeholder={leavingId === tabPane.tmuxId}
            />
          );
        })}
        {joining && <PaneTabGhost pane={joining} />}
      </div>
      <PaneHeaderItems area="pane-header.right" scope={itemScope} />
      {menuPaneId && (
        <PaneContextMenu
          paneId={menuPaneId}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={closeContextMenu}
          onRename={() => send({ type: 'RENAME_PANE', paneId: menuPaneId })}
        />
      )}
    </div>
  );
}
