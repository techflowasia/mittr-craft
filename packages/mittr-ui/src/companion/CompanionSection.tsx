import React from 'react';
import { SettingsSection, SettingsCheckboxRow, SETTINGS_FIELDS_STACK_CLASS, SETTINGS_HELPER_CLASS } from '../../../ui/src/components/sections/shared/SettingsSection';
import { Button } from '../../../ui/src/components/ui/button';
import { useI18nStore } from '../../../ui/src/lib/i18n/store';
import { MittrErrorBoundary } from '../MittrErrorBoundary';
import { useMittrT } from '../strings/mittrT';
import { companionApi, MOODS, type CompanionSettings, type CompanionPatch } from './companionApi';

type Props = {
  settings: CompanionSettings;
  busy: boolean;
  errors: Record<string, string>;
  onSave: (patch: CompanionPatch) => void;
  onUpload: (slot: string, file: File) => void;
  onRemove: () => void;
};

export function CompanionSectionView({ settings, busy, errors, onSave, onUpload, onRemove }: Props): React.ReactNode {
  useI18nStore((state) => state.locale);
  const t = useMittrT();
  const [name, setName] = React.useState(settings.name);
  React.useEffect(() => setName(settings.name), [settings.name]);
  const disabled = busy || !settings.canChange;
  const complete = MOODS.every((mood) => settings.pictures.includes(`${mood}.png`));
  const save = (patch: Partial<CompanionPatch>) => onSave({ enabled: settings.enabled, character: settings.character, name, ...patch });
  return <SettingsSection title={t('mittr.companion.title')}>
    <div className={SETTINGS_FIELDS_STACK_CLASS}>
      <SettingsCheckboxRow checked={settings.enabled} onChange={(enabled) => save({ enabled })} label={t('mittr.companion.enabled')} disabled={disabled} />
      <label className="flex flex-wrap items-center gap-3">{t('mittr.companion.character')}<select className="rounded-md border border-border bg-background p-2" value={settings.character} disabled={disabled} onChange={(event) => save({ character: event.target.value === 'custom' ? 'custom' : 'builtin' })}>
        <option value="builtin">{t('mittr.companion.builtin')}</option>
        <option value="custom" disabled={!complete}>{t('mittr.companion.custom')}</option>
      </select></label>
      <label className="flex flex-wrap items-center gap-3">{t('mittr.companion.name')}<input className="rounded-md border border-border bg-background p-2" value={name} maxLength={60} disabled={disabled} onChange={(event) => setName(event.target.value)} onBlur={() => { if (name !== settings.name) save({ name }); }} /></label>
      <p className={SETTINGS_HELPER_CLASS}>{t('mittr.companion.help')}</p>
      <div className="grid gap-4 sm:grid-cols-2">{MOODS.map((mood) => <fieldset className="min-w-0 rounded-md bg-muted/30 p-3" key={mood} disabled={disabled}>
        <legend>{t(`mittr.companion.${mood}`)}</legend>
        {['', '-2'].map((suffix) => {
          const slot = `${mood}${suffix}.png`;
          return <label key={slot} className="block">{t(suffix ? 'mittr.companion.second' : 'mittr.companion.first')}
            {settings.pictures.includes(slot) ? ` — ${t('mittr.companion.added')}` : ''}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUpload(slot, file);
              event.target.value = '';
            }} />
            {errors[slot] ? <span role="alert">{errors[slot]}</span> : null}
          </label>;
        })}
      </fieldset>)}</div>
      <Button variant="outline" disabled={disabled || settings.pictures.length === 0} onClick={onRemove}>{t('mittr.companion.remove')}</Button>
      {errors.settings ? <p role="alert">{errors.settings}</p> : null}
    </div>
  </SettingsSection>;
}

function CompanionSection(): React.ReactNode {
  const t = useMittrT();
  const [settings, setSettings] = React.useState<CompanionSettings | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    void companionApi.load().then((value) => { if (active) setSettings(value); }).catch(() => { if (active) setErrors({ settings: t('mittr.companion.failed') }); });
    return () => { active = false; };
  }, [t]);
  const run = async (slot: string, action: () => Promise<CompanionSettings>) => {
    setBusy(true);
    setErrors((before) => ({ ...before, [slot]: '' }));
    try { setSettings(await action()); }
    catch { setErrors((before) => ({ ...before, [slot]: t(slot === 'settings' ? 'mittr.companion.failed' : 'mittr.companion.invalid') })); }
    finally { setBusy(false); }
  };
  if (!settings) return errors.settings ? <p role="alert">{errors.settings}</p> : null;
  return <CompanionSectionView settings={settings} busy={busy} errors={errors}
    onSave={(patch) => { void run('settings', () => companionApi.save(patch)); }}
    onRemove={() => { void run('settings', () => companionApi.remove()); }}
    onUpload={(slot, file) => {
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 2 * 1024 * 1024) {
        setErrors((before) => ({ ...before, [slot]: t('mittr.companion.invalid') }));
        return;
      }
      void run(slot, () => companionApi.upload(slot, file));
    }} />;
}

export function CompanionSettingsItem(): React.ReactNode {
  return <MittrErrorBoundary fallback={null}><CompanionSection /></MittrErrorBoundary>;
}
