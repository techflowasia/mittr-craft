import { SuggestionStyleSettingsItem } from './chat/SuggestionStyleSection';
import { CompanionSettingsItem } from './companion/CompanionSection';
import { MittrToolsSettingsItem } from './tools/MittrToolsSection';
import { MittrVoiceSettingsItem } from './voice/MittrVoiceSection';
import { WorkTrackingSettingsItem } from './work-tracking/WorkTrackingSection';
import { SidebarSideSettingsItem } from './layout/SidebarSideSection';
import { SessionAlertsSettingsItem } from './session-alerts/SessionAlertsSection';

export const INTEGRATIONS_PAGE = [WorkTrackingSettingsItem, MittrToolsSettingsItem, SuggestionStyleSettingsItem, MittrVoiceSettingsItem, SessionAlertsSettingsItem, CompanionSettingsItem, SidebarSideSettingsItem];
