import { atSize } from '../scenario';
import scenario from './pane-header-ops';

/** `pane-header-ops` at 80 x 24 for the UI checks, up to `zoomed`. */
export default atSize(scenario, 80, 24, 'zoomed');
