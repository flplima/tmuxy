/**
 * Which look a mock draws: the app's (`app`, what the UI checks hold the app
 * to, pixel for pixel) or the proposed look (`proposed`, `proposedLook.css`:
 * a darker pane header with its text in the theme's accent, every header line
 * as wide as the pane's edge, hairlines on the phone). The motion page and the
 * looping mock of a motion story draw the proposed look; the static checks
 * draw the app's, the default.
 */

import { createContext, useContext } from 'react';

export type MockLook = 'app' | 'proposed';

export const MockLookContext = createContext<MockLook>('app');

/** The class a mock's root takes for the look it draws. */
export const useLookClass = (): string =>
  useContext(MockLookContext) === 'proposed' ? ' uim-proposed' : '';
