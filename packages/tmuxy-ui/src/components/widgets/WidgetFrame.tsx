/**
 * The base every widget is drawn in. The registry puts each registered widget
 * inside it (registry.ts), so none has to ask: the pane's terminal type, a box
 * no wider than the pane, and "Loading..." while the widget's code loads. A
 * widget says its own waiting and failures with `WidgetMessage`.
 */

import { Suspense, type ReactNode } from 'react';
import './WidgetFrame.css';

/** One line in the middle of the widget: what it is waiting for, or why it has nothing. */
export function WidgetMessage({ children = 'Loading...' }: { children?: ReactNode }) {
  return <div className="widget-message">{children}</div>;
}

export function WidgetFrame({ children }: { children: ReactNode }) {
  return (
    <div className="widget-frame" data-widget-frame="">
      <Suspense fallback={<WidgetMessage />}>{children}</Suspense>
    </div>
  );
}
