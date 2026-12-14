import { mittrEn } from './mittr.en';
import { companionTh } from './companion.th';
import { useI18nStore } from '../../../ui/src/lib/i18n/store';

export type MittrKey = keyof typeof mittrEn;

export type MittrParams = Readonly<Partial<Record<string, string | number>>>;

export function mittrT(key: MittrKey, vars?: MittrParams): string {
  const thai = Object.hasOwn(companionTh, key) && useI18nStore.getState().locale === 'en'
    && typeof navigator !== 'undefined' && typeof navigator.language === 'string' && navigator.language.toLowerCase().startsWith('th');
  const template = thai && Object.hasOwn(companionTh, key)
    ? companionTh[key as keyof typeof companionTh] : mittrEn[key];
  if (!vars) return template;
  return template.replace(/\{([^{}]+)\}/g, (match, name: string) => {
    const value = vars[name.trim()];
    return value === undefined ? match : String(value);
  });
}

export function useMittrT(): typeof mittrT {
  return mittrT;
}
