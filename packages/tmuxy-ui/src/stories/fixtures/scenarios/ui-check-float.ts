import { atSize } from '../scenario';
import scenario from './float-and-drawer';

/** `float-and-drawer` at 80 x 24 for the UI checks, up to `float`. */
export default atSize(scenario, 80, 24, 'float');
