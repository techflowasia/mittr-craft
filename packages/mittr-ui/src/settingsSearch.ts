import type { SettingsSearchItem } from '../../ui/src/lib/settings/search';
import { mittrT } from './strings/mittrT';

export const SETTINGS_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  { id: 'mittr.companion', page: 'appearance', get literalTitle() { return mittrT('mittr.companion.title'); }, keywords: ['companion', 'show companion', 'character', 'pictures', 'size'] },
  { id: 'mittr.sidebarSide', page: 'appearance', get literalTitle() { return mittrT('mittr.sidebarSide.title'); }, keywords: ['sidebar', 'side', 'left', 'right'] },
  { id: 'mittr.suggestions', page: 'chat', get literalTitle() { return mittrT('mittr.chat.suggestions.title'); }, keywords: ['suggestions', 'next step', 'unfinished'] },
  { id: 'mittr.sessionAlerts', page: 'notifications', literalTitle: 'Session alerts', keywords: ['webhook', 'session alerts', 'shared secret'] },
  { id: 'mittr.voice', page: 'voice', get literalTitle() { return mittrT('mittr.voice.title'); }, keywords: ['voice', 'dictation', 'read aloud', 'speech'] },
];
