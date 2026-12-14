import { expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CompanionSectionView } from './CompanionSection';
import { I18nProvider } from '../../../ui/src/lib/i18n';
import { mittrT } from '../strings/mittrT';
import { companionTh } from '../strings/companion.th';
import { useI18nStore } from '../../../ui/src/lib/i18n/store';
import { companionApi, companionUploadError, companionRequestError } from './companionApi';

test('custom character cannot be selected before all six first frames exist', () => {
  for (const count of [0, 5, 6]) {
    const pictures = ['idle.png', 'working.png', 'asking.png', 'alert.png', 'celebrate.png', 'sleepy.png'].slice(0, count);
    const html = renderToStaticMarkup(<I18nProvider><CompanionSectionView settings={{ enabled: true, character: 'builtin', name: '', scale: 1, position: null, pictures, canChange: true }} busy={false} errors={{}} onSave={() => {}} onUpload={() => {}} onRemove={() => {}} /></I18nProvider>);
    const custom = html.match(/<option[^>]*value="custom"[^>]*>/)?.[0];
    expect(custom).toBeDefined();
    expect(custom?.includes('disabled')).toBe(count < 6);
  }
});

test('filled slots have thumbnails and styled upload buttons with hidden native inputs', () => {
  const html = renderToStaticMarkup(<I18nProvider><CompanionSectionView settings={{ enabled: true, character: 'builtin', name: '', scale: 1, position: null, pictures: ['idle.png'], canChange: true }} busy={false} errors={{ 'idle.png': 'Choose a picture no larger than 2 MB' }} onSave={() => {}} onUpload={() => {}} onRemove={() => {}} /></I18nProvider>);
  expect(html).toContain('data-slot="button"');
  expect(html).toContain('type="file" hidden=""');
  expect(html).toContain('alt="Idle');
  expect(html).toContain('Choose a picture no larger than 2 MB');
  expect(html).toContain('type="range"');
  expect(html).toContain('Reset position and size');
});

test('oversized uploads and body-parser failures have a specific size error', () => {
  expect(companionUploadError({ size: 2 * 1024 * 1024 + 1, type: 'image/png' })).toBe('tooLarge');
  expect(companionUploadError({ size: 42, type: 'text/plain' })).toBe('invalid');
  expect(companionUploadError({ size: 42, type: 'image/gif' })).toBeNull();
  expect(companionRequestError('Invalid request body', 400)).toBe('tooLarge');
  expect(companionRequestError('', 413)).toBe('tooLarge');
});

test('oversized files stop before file reading or a network upload', async () => {
  await expect(companionApi.upload('idle.png', { size: 2 * 1024 * 1024 + 1, type: 'image/png' } as File)).rejects.toThrow('tooLarge');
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
