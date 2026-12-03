import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { paneWidgetOf, registeredWidgetNames, registerWidget } from '../registry';
import { pid } from '../../../test/wire';
import '../builtins';

// What is under test is the box each widget lands in, not what it draws: the
// built-ins' components need the whole app around them. A widget added without
// a stand-in here renders for real, and still has to land in the frame.
vi.mock('../TmuxyTree', () => ({ TmuxyTree: () => <p>drawn</p> }));
vi.mock('../preview/PreviewWidgetLoader', () => ({ PreviewWidgetLoader: () => <p>drawn</p> }));
vi.mock('../../customize/CustomizeWidget', () => ({ CustomizeWidget: () => <p>drawn</p> }));

const widgetNamed = (name: string) => {
  const marker = [...`__TMUXY_WIDGET__:${name}`].map((c) => ({ c }));
  const widget = paneWidgetOf({
    tmuxId: pid('%1'),
    content: [marker],
    paneWidget: name,
    height: 1,
  });
  if (!widget) throw new Error(`no widget ${name}`);
  return widget;
};

const renderNamed = (name: string) => {
  const { definition, lines } = widgetNamed(name);
  const Widget = definition.component;
  return render(<Widget paneId={pid('%1')} lines={lines} />);
};

describe('the widget frame', () => {
  it('holds every registered widget', () => {
    const names = registeredWidgetNames();
    expect(names).toEqual(expect.arrayContaining(['tree', 'preview', 'customize']));
    for (const name of names) {
      const { container, unmount } = renderNamed(name);
      const frame = container.firstElementChild;
      expect(frame?.hasAttribute('data-widget-frame'), name).toBe(true);
      expect(frame?.childElementCount, name).toBeGreaterThan(0);
      unmount();
    }
  });

  it('says "Loading..." while a widget’s code loads', () => {
    registerWidget('never-loads', { component: lazy(() => new Promise<never>(() => {})) });
    renderNamed('never-loads');
    expect(screen.getByText('Loading...').closest('[data-widget-frame]')).not.toBeNull();
  });
});
