import { useId } from 'react';
import { t } from '@/lib/i18n';

export function Logo({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset=".55" stopColor="#3b82f6" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0d1d4a" />
          <stop offset="1" stopColor="#050b20" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#b${id})`} />
      <rect
        x=".5"
        y=".5"
        width="63"
        height="63"
        rx="15.5"
        fill="none"
        stroke={`url(#g${id})`}
        strokeOpacity=".45"
      />
      <path
        d="M14 44c8 0 10-24 18-24s10 24 18 24"
        fill="none"
        stroke={`url(#g${id})`}
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="14" cy="44" r="5" fill="#22d3ee" />
      <circle cx="50" cy="44" r="5" fill="#8b5cf6" />
      <circle cx="32" cy="20" r="5" fill="#60a5fa" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <Logo className="h-9 w-9 drop-shadow-[0_0_14px_rgb(59_130_246/0.55)]" />
      <div className="leading-none">
        <div className="text-[15px] font-bold tracking-[0.14em] text-white">{t('RAYZA')}</div>
        <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.32em] text-gradient">{t('Flow')}</div>
      </div>
    </div>
  );
}
