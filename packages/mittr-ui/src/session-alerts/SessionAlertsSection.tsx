import React from 'react';
import { SettingsSection, SETTINGS_FIELDS_STACK_CLASS, SETTINGS_HELPER_CLASS } from '../../../ui/src/components/sections/shared/SettingsSection';
import { Button } from '../../../ui/src/components/ui/button';
import { Input } from '../../../ui/src/components/ui/input';
import { toast } from '../../../ui/src/components/ui';
import { MittrErrorBoundary } from '../MittrErrorBoundary';
import { createSessionAlertsApi, SESSION_EVENTS, type SessionAlertPatch, type SessionAlertSettings } from './sessionAlertsApi';

type Props = {
  settings: SessionAlertSettings;
  busy: boolean;
  onSave: (patch: SessionAlertPatch) => Promise<void>;
  onTest: () => Promise<void>;
};

export function SessionAlertsSectionView({ settings, busy, onSave, onTest }: Props): React.ReactNode {
  const [url, setUrl] = React.useState(settings.webhookUrl);
  const [secret, setSecret] = React.useState('');
  const [replaceSecret, setReplaceSecret] = React.useState(false);
  const locked = busy || !settings.canChange;
  return (
    <SettingsSection title="Session alerts" description="Tell your CLI or HTTP workflow when a session needs you. Webhooks use HTTP(S), signed with HMAC-SHA256 when a shared secret is set.">
      <form className={SETTINGS_FIELDS_STACK_CLASS} onSubmit={(event) => {
        event.preventDefault();
        void onSave({ webhookUrl: url.trim(), ...(replaceSecret ? { secret } : {}) }).then(() => { setSecret(''); setReplaceSecret(false); });
      }}>
        {!settings.canChange && <p className={SETTINGS_HELPER_CLASS}>Session alerts can be changed only on this computer.</p>}
        <label className="block space-y-2">Webhook URL<Input type="url" value={url} disabled={locked} placeholder="https://example.com/events" onChange={(event) => setUrl(event.target.value)} /></label>
        <label className="block space-y-2">Shared secret<Input type="password" value={secret} disabled={locked} autoComplete="new-password" placeholder={settings.hasSecret ? 'Secret stored. Leave unchanged to keep it.' : 'Optional'} onChange={(event) => { setSecret(event.target.value); setReplaceSecret(true); }} /></label>
        {settings.hasSecret && <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => { setSecret(''); setReplaceSecret(true); }}>Clear shared secret</Button>}
        <p className={SETTINGS_HELPER_CLASS}>Private network addresses are refused except localhost. An empty URL turns off webhook delivery.</p>
        {SESSION_EVENTS.map((name) => (
          <label key={name} className="flex items-center gap-2">
            <input type="checkbox" checked={settings.events[name]} disabled={locked} onChange={(event) => { void onSave({ events: { [name]: event.target.checked } }); }} />
            {name}
          </label>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={locked}>Save session alerts</Button>
          <Button type="button" variant="outline" size="sm" disabled={locked || !settings.webhookUrl} onClick={() => { void onTest(); }}>Send test event</Button>
        </div>
        <p className={SETTINGS_HELPER_CLASS}>The test uses saved settings and sends an idle event even when that event is disabled.</p>
      </form>
    </SettingsSection>
  );
}

function SessionAlertsSection(): React.ReactNode {
  const [api] = React.useState(() => createSessionAlertsApi());
  const [settings, setSettings] = React.useState<SessionAlertSettings | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    void api.load().then((value) => { if (active) setSettings(value); }).catch(() => { if (active) setError('Could not load session alerts'); });
    return () => { active = false; };
  }, [api]);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await work(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Session alert request failed'); }
    finally { setBusy(false); }
  };
  return <>
    {error && <p role="alert" className={SETTINGS_HELPER_CLASS}>{error}</p>}
    {settings && <SessionAlertsSectionView settings={settings} busy={busy} onSave={(patch) => run(async () => { setSettings(await api.save(patch)); })} onTest={() => run(async () => { await api.test(); toast.success('Test event sent'); })} />}
  </>;
}

export function SessionAlertsSettingsItem(): React.ReactNode {
  return <div data-settings-item="mittr.sessionAlerts"><MittrErrorBoundary fallback={null}><SessionAlertsSection /></MittrErrorBoundary></div>;
}
