import React from 'react';
import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@/lib/i18n';
mock.module('@/components/sections/shared/SettingsSection', () => ({
  SettingsSection: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
  SettingsCheckboxRow: ({ label, info }: { label: string; info?: string }) => <div>{label}{info}</div>,
  SETTINGS_OPTION_STACK_CLASS: '',
}));

const { SessionWorkSettings } = await import('./SessionWorkSettings');

test('explains that tracked sessions remain in their projects', () => {
  const html = renderToStaticMarkup(<I18nProvider><SessionWorkSettings /></I18nProvider>);
  expect(html).toContain('remain in their projects');
  expect(html).not.toContain('only in this block');
});
