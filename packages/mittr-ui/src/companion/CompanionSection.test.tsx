import { expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CompanionSectionView } from './CompanionSection';
import { I18nProvider } from '../../../ui/src/lib/i18n';
import { mittrT } from '../strings/mittrT';
import { companionTh } from '../strings/companion.th';
import { useI18nStore } from '../../../ui/src/lib/i18n/store';

test('custom character cannot be selected before all six first frames exist', () => {
  for (const count of [0, 5, 6]) {
    const pictures = ['idle.png', 'working.png', 'asking.png', 'alert.png', 'celebrate.png', 'sleepy.png'].slice(0, count);
    const html = renderToStaticMarkup(<I18nProvider><CompanionSectionView settings={{ enabled: true, character: 'builtin', name: '', pictures, canChange: true }} busy={false} errors={{}} onSave={() => {}} onUpload={() => {}} onRemove={() => {}} /></I18nProvider>);
    const custom = html.match(/<option[^>]*value="custom"[^>]*>/)?.[0];
    expect(custom).toBeDefined();
    expect(custom?.includes('disabled')).toBe(count < 6);
  }
});

test('companion text uses Thai on Thai systems without changing other Mittr strings', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const locale = useI18nStore.getState().locale;
  try {
    useI18nStore.setState({ locale: 'en' });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { language: 'th-TH' } });
    expect(mittrT('mittr.companion.title')).toBe(companionTh['mittr.companion.title']);
    expect(mittrT('mittr.signIn.action')).toBe('Sign in with Mittr');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
    expect(mittrT('mittr.companion.title')).toBe('Companion');
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else Reflect.deleteProperty(globalThis, 'navigator');
    useI18nStore.setState({ locale });
  }
});
