import type { Scenario } from '../scenario';
import phoneTwoTabs from './phone-two-tabs';

/** The same two tabs at the 80 x 42 an upright 390 x 844 phone asks for. */
const scenario: Scenario = { ...phoneTwoTabs, rows: 42 };
export default scenario;
