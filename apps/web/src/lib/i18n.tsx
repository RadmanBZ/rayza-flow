/**
 * Tiny, dependency-free i18n layer (English + Persian).
 *
 * - English source strings are the keys: `t('Invoices')`. A missing Persian entry
 *   falls back to English, so the UI never shows a raw key.
 * - `t()` is a plain function (no hook), so it also works in helpers and column
 *   definitions. The provider remounts the tree when the locale changes, which
 *   re-renders every string in one pass and keeps React Query's cache intact.
 * - The choice is persisted in localStorage and mirrored on <html lang/dir>.
 * - Numbers stay Western (0-9) in both languages by design.
 */
import { Fragment, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { fa } from './fa';

export type Locale = 'en' | 'fa';
export const LOCALE_KEY = 'rayza.locale';

let active: Locale = typeof window === 'undefined' ? 'en' : readStored();
const listeners = new Set<() => void>();

function readStored(): Locale {
  try {
    return localStorage.getItem(LOCALE_KEY) === 'fa' ? 'fa' : 'en';
  } catch {
    return 'en';
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === LOCALE_KEY && cb();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

export function setLocale(next: Locale) {
  try {
    localStorage.setItem(LOCALE_KEY, next);
  } catch {
    /* private mode: keep it for this tab only */
  }
  listeners.forEach((cb) => cb());
}

export const getLocale = (): Locale => active;
export const isRtl = (): boolean => active === 'fa';

type Vars = Record<string, string | number | null | undefined>;

/** Translate an English source string. `{name}` placeholders are filled from `vars`. */
export function t(text: string, vars?: Vars): string {
  if (active === 'en') return vars ? fill(text, vars, false) : text;
  const out = fa[text] ?? fa[text.toLowerCase()] ?? text;
  return vars ? fill(out, vars, true) : out;
}

const LRI = '\u2066', PDI = '\u2069';
const ARABIC_SCRIPT = /[\u0600-\u06FF]/;

/**
 * Fill `{name}` placeholders. In RTL, Latin/number values (dates, amounts, refs like INV-0042, "12.5%")
 * are wrapped in Unicode isolates so the bidi algorithm cannot flip their parts around.
 */
function fill(text: string, vars: Vars, rtl: boolean): string {
  return text.replace(/\{(\w+)\}(%?)/g, (m, k: string, pctSign: string) => {
    if (!(k in vars)) return m;
    const v = String(vars[k] ?? '') + pctSign;
    return rtl && v && !ARABIC_SCRIPT.test(v) ? LRI + v + PDI : v;
  });
}

/** Translate a value that may or may not be a string (labels from config, enum values from the API). */
export function tr<T>(value: T): T {
  if (typeof value !== 'string' || active === 'en') return value;
  return (fa[value] ?? fa[value.toLowerCase()] ?? fa[value.replace(/[_-]+/g, ' ')] ?? value) as T;
}

/** Keep a Latin/number fragment (e.g. "+12.5%") in one piece inside RTL text. */
export const ltr = (s: string): string => (active === 'fa' ? LRI + s + PDI : s);

/** Locale tag for Intl date formatting: Persian month names, Gregorian calendar, Western digits. */
export const dateLocale = (en = 'en-GB') => (active === 'fa' ? 'fa-IR-u-ca-gregory-nu-latn' : en);

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, readStored, () => 'en');
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  active = locale;
  useEffect(() => {
    const html = document.documentElement;
    html.lang = locale;
    html.dir = locale === 'fa' ? 'rtl' : 'ltr';
    // Reveal the page once the stored locale is actually on screen (see the inline boot script).
    if (locale === readStored()) html.classList.remove('i18n-pending');
  }, [locale]);
  return <Fragment key={locale}>{children}</Fragment>;
}

/** Runs before first paint: applies the saved direction and hides the page until React switches language. */
export const I18N_BOOT_SCRIPT = `try{if(localStorage.getItem('${LOCALE_KEY}')==='fa'){var h=document.documentElement;h.lang='fa';h.dir='rtl';h.classList.add('i18n-pending');setTimeout(function(){h.classList.remove('i18n-pending')},1500)}}catch(e){}`;
