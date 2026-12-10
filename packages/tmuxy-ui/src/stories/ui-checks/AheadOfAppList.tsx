/**
 * The list of where every mock is ahead of the app (`aheadOfApp.ts`), as the
 * static UI checks hold it: each element, the pane's state, the property, the
 * rule on each side and the computed values on each face where they differ.
 */

import { AHEAD_OF_APP } from './aheadOfApp';

const cell = { borderBottom: '1px solid #8884', padding: '4px 8px', verticalAlign: 'top' } as const;

export function AheadOfAppList() {
  return (
    <table data-ahead-of-app style={{ borderCollapse: 'collapse', width: '100%' }}>
      <thead>
        <tr>
          {['Element', 'Pane', 'Property', 'App today', 'Mock', 'Values (app, then mock)'].map(
            (h) => (
              <th key={h} style={{ ...cell, textAlign: 'left' }}>
                {h}
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {AHEAD_OF_APP.map((e) => (
          <tr key={`${e.element} ${e.state}`}>
            <td style={cell}>{e.element}</td>
            <td style={cell}>{e.state}</td>
            <td style={cell}>
              <code>{e.property}</code>
            </td>
            <td style={cell}>
              <code>{e.app}</code>
            </td>
            <td style={cell}>
              <code>{e.mock}</code>
            </td>
            <td style={cell}>
              {Object.entries(e.values).map(([face, v]) => (
                <div key={face}>
                  {face}: <code>{v.app}</code>, <code>{v.mock}</code>
                </div>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
