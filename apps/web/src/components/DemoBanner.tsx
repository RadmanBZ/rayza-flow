import { Github, Info } from 'lucide-react';
import { IS_DEMO } from '@/lib/demo';
import { t } from '@/lib/i18n';

/** Shown only in the static GitHub Pages build: says plainly that data is a recorded, read-only snapshot. */
export function DemoBanner() {
  if (!IS_DEMO) return null;
  return (
    <div className="relative z-20 flex items-center justify-center gap-2 border-b border-ink-700/50 bg-blue-500/10 px-4 py-1.5 text-center text-xs text-ink-200">
      <Info className="h-3.5 w-3.5 shrink-0 text-blue-300" />
      <span>
        <b className="font-semibold text-white">{t('Live demo')}</b> {t('· read-only snapshot of the real API')}<span className="hidden md:inline"> {t('· 21 days of seeded runs, logs replay from recorded executions')}</span>
      </span>
      <a
        href="https://github.com/RadmanBZ/rayza-flow"
        target="_blank"
        rel="noreferrer"
        className="ms-1 hidden items-center gap-1 font-semibold text-white hover:underline sm:inline-flex"
      >
        <Github className="h-3.5 w-3.5" /> {t('Source')}</a>
    </div>
  );
}
