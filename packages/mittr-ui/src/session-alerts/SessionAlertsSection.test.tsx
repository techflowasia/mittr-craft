import { expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as section from './SessionAlertsSection';
import { I18nProvider } from '../../../ui/src/lib/i18n';

test('session alert fields include URL, password, each event and a test action', () => {
  const html = renderToStaticMarkup(<I18nProvider><section.SessionAlertsSectionView settings={{ webhookUrl: '', events: { 'session.idle': true, 'form.created': false, 'permission.asked': true, 'goal.blocked': true, 'goal.completed': true }, hasSecret: true, canChange: true }} busy={false} onSave={async () => {}} onTest={async () => {}} /></I18nProvider>);
  expect(html).toContain('Session alerts');
  expect(html).toContain('type="url"');
  expect(html).toContain('type="password"');
  expect(html).toContain('Send test event');
  for (const event of ['session.idle', 'form.created', 'permission.asked', 'goal.blocked', 'goal.completed']) expect(html).toContain(event);
  expect(html.match(/type="checkbox"/g)?.length).toBe(5);
});

test('remote or saving settings disable all controls', () => {
  const html = renderToStaticMarkup(<I18nProvider><section.SessionAlertsSectionView settings={{ webhookUrl: '', events: { 'session.idle': true, 'form.created': true, 'permission.asked': true, 'goal.blocked': true, 'goal.completed': true }, hasSecret: false, canChange: false }} busy={false} onSave={async () => {}} onTest={async () => {}} /></I18nProvider>);
  expect(html).toContain('disabled');
  expect(html).toContain('only on this computer');
});
