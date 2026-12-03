import type { WidgetDefinition } from '../widgets/registry';
import { CustomizeWidget } from './CustomizeWidget';
import { CUSTOMIZE_TAB_NAME } from '../../domain/paneWidget';

/** nf-fa-cog: settings. */
const COG_ICON = '';

export const customizeWidget: WidgetDefinition = {
  component: CustomizeWidget,
  icon: COG_ICON,
  selectTitle: () => CUSTOMIZE_TAB_NAME,
};
