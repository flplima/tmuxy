import { atSize } from '../scenario';
import scenario from './panes';

/** `panes` at 80 x 24 for the UI checks, up to `side-by-side`. */
export default atSize(scenario, 80, 24, 'side-by-side');
