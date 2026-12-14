import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ProviderLogo } from '../../ui/src/components/ui/ProviderLogo';
import { ThemeSystemProvider } from '../../ui/src/contexts/ThemeSystemContext';
import { I18nProvider } from '../../ui/src/lib/i18n';
import { dict as enDict } from '../../ui/src/lib/i18n/messages/en';
import { overlayDictionary, ProductSlot, remoteModelCatalogAllowed, translateProductSessionAuthDescription, useProductModelPicker } from '../../ui/src/lib/product-plugins';
import { MittrAccountMenu } from './accounts/MittrAccountMenu';
import { SuggestionStyleSettingsItem } from './chat/SuggestionStyleSection';
import { INTEGRATIONS_PAGE } from './integrationsPage';
import { CompanionSettingsItem } from './companion/CompanionSection';
import { SidebarSideSettingsItem } from './layout/SidebarSideSection';
import { SessionAlertsSettingsItem } from './session-alerts/SessionAlertsSection';
import { buildSettingsSearchResults } from '../../ui/src/lib/settings/search';
import { MittrRoot } from './MittrRoot';
import { MITTRCRAFT_UI_PLUGIN } from './product-ui-plugin';
import { SIDEBAR_FOOTER } from './sidebarFooter';
import { strings } from './strings/en';
import { mittrT } from './strings/mittrT';
import { MittrToolsSettingsItem } from './tools/MittrToolsSection';
import { TodayFooterItem } from './today/TodayButton';
import { TodayPage } from './today/TodayPage';
import { SidebarProfile } from './ui-auth/SidebarProfile';
import { ComposerVoiceActions } from './voice/ComposerVoiceActions';
import { MittrVoiceSettingsItem } from './voice/MittrVoiceSection';
import { useMittrDictationBlock } from './voice/useMittrDictationBlock';
import { MyWorkFooterItem } from './work/MyWorkButton';
import { WorkTrackingSettingsItem } from './work-tracking/WorkTrackingSection';

const MISLEADING = [
  'an MittrCraft',
  'An MittrCraft',
  'MittrCraft MittrCraft',
  'Install MittrCraft',
  'MittrCraft {version}',
  'the the ',
  'your the ',
];

describe('MittrCraft UI plugin', () => {
  const merged = overlayDictionary('en', enDict);

  test('the merged English dictionary names no OpenChamber or OpenCode product', () => {
    const leftovers = Object.entries(merged)
      .filter(([key, value]) => /\bOpenChamber\b/.test(value) && !(key in strings));
    expect(leftovers).toEqual([]);
  });

  test('no merged English value reads as installing or updating the app in place of the engine', () => {
    const offenders = Object.entries(merged)
      .flatMap(([key, value]) => MISLEADING.filter((phrase) => value.includes(phrase)).map((phrase) => `${key}: ${phrase}`));
    expect(offenders).toEqual([]);
  });

  test('no merged English value calls the engine MittrCraft or shows an engine version as the app version', () => {
    const engineAsApp = [
      /MittrCraft that MittrCraft/,
      /MittrCraft starts MittrCraft/,
      /MittrCraft, MittrCraft/,
      /start this MittrCraft/,
      /MittrCraft (?:plugins?|config)\b/,
      /MittrCraft (?:older than )?v?\d+\.\d/,
    ];
    const offenders = Object.entries(merged)
      .flatMap(([key, value]) => engineAsApp.filter((pattern) => pattern.test(value)).map((pattern) => `${key}: ${pattern}`));
    expect(offenders).toEqual([]);
  });

  test('the About dialog says only "Version" under the app name and drops the community tagline', () => {
    expect(merged['aboutDialog.openChamberVersionLabel']).toBe('Version {version}');
    expect(merged['aboutDialog.footerNote']).toBe('');
  });

  test('every override keeps the placeholders of the value it replaces', () => {
    const placeholders = (value: string) => (value.match(/\{[^{}]+\}/g) ?? []).sort();
    const changed = Object.entries(strings)
      .filter(([key, value]) => placeholders(value).join() !== placeholders(enDict[key as keyof typeof enDict]).join())
      .map(([key]) => key);
    expect(changed).toEqual([]);
  });
});

describe('MittrCraft integrations page', () => {
  test('the integrations page carries Work tracking', () => {
    const html = renderToStaticMarkup(
      React.createElement(I18nProvider, null, React.createElement(ProductSlot, { name: 'integrations-page' })),
    );
    expect(html).toContain(`>${mittrT('mittr.workTracking.title')}</h2>`);
  });

  test('the integrations slot holds only Work tracking and MittrCraft tools', () => {
    expect(INTEGRATIONS_PAGE).toEqual([WorkTrackingSettingsItem, MittrToolsSettingsItem]);
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['integrations-page']).toBe(INTEGRATIONS_PAGE);
  });

  test('each settings slot owns its controls, with Companion first on Appearance', () => {
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['appearance-page']).toEqual([CompanionSettingsItem, SidebarSideSettingsItem]);
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['chat-page']).toBe(SuggestionStyleSettingsItem);
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['notifications-page']).toBe(SessionAlertsSettingsItem);
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['voice-page']).toBe(MittrVoiceSettingsItem);
    const html = renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(ProductSlot, { name: 'integrations-page' })));
    for (const text of ['Companion', 'Show companion', 'Session alerts', mittrT('mittr.chat.suggestions.title'), mittrT('mittr.voice.title'), mittrT('mittr.sidebarSide.title')]) {
      expect(html).not.toContain(text);
    }
  });

  test('settings search sends Companion and Show companion to Appearance', () => {
    const runtimeCtx = { isVSCode: false, isWeb: true, isDesktop: false, isMobile: false, isDesktopLocalOrigin: false, isMac: false, isWindows: false, isLinux: false, routingAvailable: false, enterpriseMode: false, jevBlockedByEnterprise: false };
    for (const query of ['Companion', 'Show companion']) {
      const results = buildSettingsSearchResults({ query, runtimeCtx, t: (key) => overlayDictionary('en', enDict)[key], getPageTitle: (page) => page });
      expect(results.find(({ id }) => id === 'mittr.companion')?.page).toBe('appearance');
    }
  });

  test('each page slot renders the search targets for its items even while settings load', () => {
    const targets = [
      ['appearance-page', ['mittr.companion', 'mittr.sidebarSide']],
      ['chat-page', ['mittr.suggestions']],
      ['notifications-page', ['mittr.sessionAlerts']],
      ['voice-page', ['mittr.voice']],
    ] as const;
    for (const [name, ids] of targets) {
      const html = renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(ProductSlot, { name })));
      for (const id of ids) expect(html).toContain(`data-settings-item="${id}"`);
      if (ids[1]) expect(html.indexOf(ids[0])).toBeLessThan(html.indexOf(ids[1]));
    }
  });
});

describe('MittrCraft model picker and providers page', () => {
  test('the picker shows only Mittr until the switch is known to be on', () => {
    const shown: Record<string, boolean> = {};
    const Probe = () => {
      const decorations = useProductModelPicker(false);
      for (const id of ['mittr', 'openai', 'opencode']) shown[id] = decorations.isProviderShown(id);
      return null;
    };
    renderToStaticMarkup(React.createElement(Probe));
    expect(shown).toEqual({ mittr: true, openai: false, opencode: false });
  });

  test('the providers page carries the switch for other providers', () => {
    const html = renderToStaticMarkup(
      React.createElement(I18nProvider, null, React.createElement(ProductSlot, { name: 'providers-page' })),
    );
    expect(html).toContain(mittrT('mittr.providers.otherProviders.label'));
    expect(html).toContain('role="switch"');
  });
});

describe('MittrCraft account controls', () => {
  const slotHtml = (name: 'sidebar-footer' | 'about-dialog' | 'about-settings') => renderToStaticMarkup(
    React.createElement(I18nProvider, null, React.createElement(ProductSlot, { name })),
  );

  test('the sidebar footer carries the account menu', () => {
    expect(slotHtml('sidebar-footer')).toContain(`aria-label="${mittrT('mittr.accounts.menu.label')}"`);
  });

  test('the footer slot holds Today first, then the account menu, then My work', () => {
    expect(SIDEBAR_FOOTER).toEqual([TodayFooterItem, MittrAccountMenu, MyWorkFooterItem, SidebarProfile]);
    const html = slotHtml('sidebar-footer');
    const today = html.indexOf(`aria-label="${mittrT('mittr.today.open')}"`);
    const accounts = html.indexOf(`aria-label="${mittrT('mittr.accounts.menu.label')}"`);
    expect(today).toBeGreaterThanOrEqual(0);
    expect(accounts).toBeGreaterThan(today);
    const myWork = html.indexOf(`aria-label="${mittrT('mittr.work.open')}"`);
    expect(accounts).toBeGreaterThanOrEqual(0);
    expect(myWork).toBeGreaterThan(accounts);
  });

  test('the About dialog and the About page carry a sign-out button', () => {
    expect(slotHtml('about-dialog')).toContain(`>${mittrT('mittr.accounts.signOut')}</button>`);
    const page = slotHtml('about-settings');
    expect(page).toContain(mittrT('mittr.accounts.about.label'));
    expect(page).toContain(`>${mittrT('mittr.accounts.signOut')}</button>`);
  });
});

describe('MittrCraft company sign-in', () => {
  test('the sign-in gate and the sidebar footer show nothing company-related until the server says it is on', () => {
    const gate = renderToStaticMarkup(
      React.createElement(I18nProvider, null, React.createElement(ProductSlot, { name: 'session-auth-methods', isTunnelLocked: false, runtime: 'web', onSignedIn: async () => true })),
    );
    expect(gate).toBe('');
    const footer = renderToStaticMarkup(
      React.createElement(I18nProvider, null, React.createElement(ProductSlot, { name: 'sidebar-footer' })),
    );
    expect(footer).not.toContain(mittrT('mittr.uiAuth.signOut'));
  });
});

describe('MittrCraft sign-in gate wording', () => {
  test('the gate says to sign in with a company account when it has no password form', () => {
    expect(translateProductSessionAuthDescription({ passwordEnabled: false, runtime: 'web' })).toBe(mittrT('mittr.uiAuth.gateDescription'));
    expect(translateProductSessionAuthDescription({ passwordEnabled: false, runtime: 'desktop-remote' })).toBe(mittrT('mittr.uiAuth.gateDescription'));
    expect(mittrT('mittr.uiAuth.gateDescription')).toBe('Sign in with your company account.');
  });

  test('the gate keeps upstream\'s line when there is a password form', () => {
    expect(translateProductSessionAuthDescription({ passwordEnabled: true, runtime: 'web' })).toBeNull();
  });

  test('a local desktop has no company sign-in, so the gate keeps upstream\'s line there', () => {
    expect(translateProductSessionAuthDescription({ passwordEnabled: false, runtime: 'desktop-local' })).toBeNull();
  });
});

describe('MittrCraft and the public model catalog', () => {
  test('the window never asks models.dev for model metadata or provider logos', () => {
    expect(remoteModelCatalogAllowed()).toBe(false);
  });

  test('the Mittr provider shows no logo rather than a remote image that fails', () => {
    expect(renderToStaticMarkup(React.createElement(ProviderLogo, { providerId: 'mittr' }))).toBe('');
  });
});

describe('MittrCraft chat messages', () => {
  const refused = {
    id: 'msg_a',
    sessionID: 'ses_1',
    role: 'assistant' as const,
    time: { created: 2 },
    agent: 'build',
    providerID: 'mittr',
    modelID: 'pm_1',
    finish: 'error' as const,
    error: { type: 'provider.quota', message: 'Weekly model quota used up', status: 402, response: { body: '{"error":{"code":"llm_quota_exhausted"}}' } },
  };

  test('the footer under a used-up latest turn offers Try again', () => {
    const footer = (isLatestTurn: boolean) => renderToStaticMarkup(
      React.createElement(ProductSlot, { name: 'assistant-message-footer', message: { info: refused, parts: [] }, isLatestTurn }),
    );
    expect(footer(true)).toContain(mittrT('mittr.quota.exhausted.retry'));
    expect(footer(false)).toBe('');
  });
});

describe('MittrCraft voice in the composer', () => {
  test("the composer-actions slot holds the Talk button and the dictation block is the plugin's", () => {
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['composer-actions']).toBe(ComposerVoiceActions);
    expect(MITTRCRAFT_UI_PLUGIN.composer?.useDictationBlock).toBe(useMittrDictationBlock);
  });
});

describe('MittrCraft Today', () => {
  test('the main-surface slot holds the Today page', () => {
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['main-surface']).toBe(TodayPage);
  });
});

describe('MittrCraft glass look', () => {
  test('the root draws the sky on the main window and the mini chat under the default theme', () => {
    for (const surface of ['main', 'mini-chat'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(I18nProvider, null, React.createElement(ThemeSystemProvider, null, React.createElement(MittrRoot, { surface, children: null }))),
      );
      expect(html).toContain('class="mittr-glass-sky"');
    }
  });
});

describe('MittrCraft activity timeline', () => {
  test('the context panel shows the activity timeline in place of the raw messages', async () => {
    const { ContextActivity } = await import('./activity/ContextActivity');
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['context-raw-messages']).toBe(ContextActivity);
  });
});

describe('MittrCraft list continuation', () => {
  test('Shift+Enter on a list item opens the next item', async () => {
    const { listContinuationEdit } = await import('./composer/listContinuation');
    expect(MITTRCRAFT_UI_PLUGIN.composerShiftEnter).toBe(listContinuationEdit);
  });
});

describe('MittrCraft sidebar side', () => {
  test('the layout reads the stored side and Appearance offers the choice', async () => {
    const { SIDEBAR_SIDE_SOURCE } = await import('./layout/sidebarSideSource');
    const { SidebarSideSettingsItem } = await import('./layout/SidebarSideSection');
    expect(MITTRCRAFT_UI_PLUGIN.sidebarSide).toBe(SIDEBAR_SIDE_SOURCE);
    expect(MITTRCRAFT_UI_PLUGIN.slots?.['appearance-page']).toContain(SidebarSideSettingsItem);
  });
});

describe('MittrCraft font options', () => {
  test('the plugin offers the Plex faces to the font pickers', async () => {
    const { PLEX_FONT_OPTIONS } = await import('./fonts/plexFontOptions');
    expect(MITTRCRAFT_UI_PLUGIN.fontOptions).toBe(PLEX_FONT_OPTIONS);
  });
});
