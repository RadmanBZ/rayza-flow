import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import type { RunEvent } from '@/lib/types';
import { t, tr } from '@/lib/i18n';

const LEVEL: Record<string, string> = {
  info: 'text-sky-300',
  warn: 'text-amber-300',
  error: 'text-rose-300',
  debug: 'text-ink-400',
};

export function LogStream({
  events,
  className,
  follow = true,
}: {
  events: RunEvent[];
  className?: string;
  follow?: boolean;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (follow) end.current?.scrollIntoView({ block: 'nearest' });
  }, [events.length, follow]);
  return (
    <div
      dir="ltr"
      className={cn('overflow-auto bg-ink-950/80 font-mono text-[11.5px] leading-[1.7]', className)}
    >
      {events.map((e) => (
        <motion.div
          key={e.id}
          initial={{ opacity: 0, x: -4 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.18 }}
          className={cn(
            'flex gap-3 px-4 hover:bg-ink-850/80',
            e.level === 'error' && 'bg-rose-500/5',
          )}
        >
          <span className="shrink-0 text-ink-500">
            {new Date(e.createdAt).toLocaleTimeString('en-GB', { hour12: false })}.
            {String(new Date(e.createdAt).getMilliseconds()).padStart(3, '0')}
          </span>
          <span className={cn('w-10 shrink-0 uppercase', LEVEL[e.level])}>{e.level}</span>
          <span className="min-w-0 break-words text-ink-100">{tr(e.message)}</span>
        </motion.div>
      ))}
      {events.length === 0 && <div className="px-4 py-3 text-ink-400">{t('Waiting for events…')}</div>}
      <div ref={end} />
    </div>
  );
}
