import { motion } from 'motion/react';
import { useId, useState } from 'react';
import { setLocale, useLocale, type Locale } from '@/lib/i18n';

const OPTIONS: { id: Locale; label: string; title: string }[] = [
  { id: 'en', label: 'EN', title: 'English' },
  { id: 'fa', label: 'فا', title: 'فارسی' },
];

/**
 * EN / فا segmented switch. The thumb slides first, then the language flips,
 * so the change feels instant and animated. The choice persists across visits.
 */
export function LangSwitch({ tone = 'light', className = '' }: { tone?: 'light' | 'dark'; className?: string }) {
  const locale = useLocale();
  const [shown, setShown] = useState<Locale | null>(null);
  const current = shown ?? locale;
  const dark = tone === 'dark';
  const thumbId = useId();
  const pick = (id: Locale) => {
    if (id === locale) return;
    setShown(id);
    window.setTimeout(() => setLocale(id), 160);
  };
  return (
    <div
      dir="ltr"
      role="radiogroup"
      aria-label="Language / زبان"
      className={`inline-flex h-8 shrink-0 items-center rounded-full p-0.5 text-[12px] font-semibold ${
        dark ? 'bg-white/[.06] ring-1 ring-white/10' : 'bg-slate-100 ring-1 ring-slate-200'
      } ${className}`}
    >
      {OPTIONS.map((o) => {
        const on = current === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            style={o.id === 'fa' ? { fontFamily: "'Vazirmatn Variable', sans-serif", fontSize: 13 } : { letterSpacing: '.04em' }}
            onClick={() => pick(o.id)}
            className={`relative z-10 grid h-7 w-9 place-items-center rounded-full transition-colors ${
              on ? (dark ? 'text-white' : 'text-slate-900') : dark ? 'text-white/50 hover:text-white/80' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            {on && (
              <motion.span
                layoutId={thumbId}
                className={`absolute inset-0 -z-10 rounded-full ${
                  dark ? 'bg-white/15 shadow-[0_2px_10px_rgba(0,0,0,.35)]' : 'bg-white shadow-[0_1px_3px_rgba(15,23,42,.18)]'
                }`}
                transition={{ type: 'spring', stiffness: 520, damping: 34 }}
              />
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
