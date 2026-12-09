import { useQuery } from '@tanstack/react-query';
import { Cpu, Server } from 'lucide-react';
import { motion } from 'motion/react';
import { Page } from '@/components/Shell';
import { Card, CardHeader, PageHeader, Skeleton, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ago, num } from '@/lib/format';
import type { Dashboard } from '@/lib/types';
import { ltr, t, tr } from '@/lib/i18n';

interface W {
  id: string;
  hostname: string;
  pid: number;
  concurrency: number;
  version: string;
  started_at: string;
  last_heartbeat_at: string;
  runs_processed: number;
  stopped_at: string | null;
  alive: boolean;
  active: number;
}

export default function Workers() {
  const q = useQuery({
    queryKey: ['workers'],
    queryFn: () => api.get<W[]>('/workers'),
    refetchInterval: 5000,
  });
  const d = useQuery({
    queryKey: ['dashboard', '1'],
    queryFn: () => api.get<Dashboard>('/dashboard?days=1'),
    refetchInterval: 5000,
  });
  const live = q.data?.filter((w) => w.alive) ?? [];
  const slots = live.reduce((s, w) => s + w.concurrency, 0);
  const busy = live.reduce((s, w) => s + w.active, 0);
  return (
    <Page>
      <PageHeader
        eyebrow={t('Operate')}
        title={t('Workers')}
        subtitle={t(
          'Stateless processes that claim runs with FOR UPDATE SKIP LOCKED and hold a lease while they work. Scale them horizontally; a crashed worker\'s runs are picked up when its lease expires.'
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { l: 'Live workers', v: live.length },
          { l: 'Slots in use', v: ltr(`${busy} / ${slots}`) },
          { l: 'Ready in queue', v: d.data?.queue.ready ?? '–' },
          { l: 'Scheduled (backoff, delay, cron)', v: d.data?.queue.scheduled ?? '–' },
        ].map((k, i) => (
          <Card
            key={k.l}
            glow
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={stagger(i)}
            className="p-5"
          >
            <div className="text-xs text-ink-300">{tr(k.l)}</div>
            <div className="mt-2 text-3xl font-semibold text-white">{k.v}</div>
          </Card>
        ))}
      </div>
      <Card className="mt-4">
        <CardHeader
          icon={<Server className="h-4 w-4" />}
          title={t('Processes')}
          subtitle={t('Heartbeat every 5 s; leases renewed every 10 s')}
        />
        <div className="space-y-2 px-4 pb-4">
          {q.isLoading && <Skeleton className="h-16" />}
          {q.data?.map((w, i) => (
            <motion.div
              key={w.id}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={stagger(i)}
              className={cn(
                'flex flex-wrap items-center gap-4 rounded-xl px-4 py-3 ring-1',
                w.alive
                  ? 'bg-emerald-400/5 ring-emerald-400/25'
                  : 'bg-ink-850/60 ring-ink-700/60 opacity-70',
              )}
            >
              <div className="relative grid h-10 w-10 place-items-center rounded-xl bg-ink-800 ring-1 ring-ink-600/60">
                <Cpu className={cn('h-5 w-5', w.alive ? 'text-emerald-300' : 'text-ink-400')} />
                {w.alive && (
                  <span className="absolute -end-1 -top-1 h-3 w-3 animate-pulse-ring rounded-full bg-emerald-400 ring-2 ring-ink-900" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-sm text-white">{w.id}</div>
                <div className="text-xs text-ink-400">{t('pid {pid} · v{version} · started {ago} ·', {
                    pid: w.pid,
                    version: w.version,
                    ago: ago(w.started_at)
                  })} 
                  {w.alive
                    ? t('heartbeat {ago}', {
                    ago: ago(w.last_heartbeat_at)
                  })
                    : t('stopped {ago}', {
                    ago: ago(w.stopped_at ?? w.last_heartbeat_at)
                  })}
                </div>
              </div>
              <div className="flex items-center gap-1">
                {Array.from({ length: w.concurrency }, (_, k) => (
                  <span
                    key={k}
                    className={cn(
                      'h-6 w-2 rounded-full',
                      k < w.active
                        ? 'bg-gradient-to-t from-neon-blue to-neon-cyan shadow-[0_0_10px_rgb(34_211_238/0.7)]'
                        : 'bg-ink-700',
                    )}
                  />
                ))}
              </div>
              <div className="w-24 text-end">
                <div className="text-sm font-semibold text-white">{num(w.runs_processed)}</div>
                <div className="text-[11px] text-ink-400">{t('runs')}</div>
              </div>
            </motion.div>
          ))}
        </div>
      </Card>
    </Page>
  );
}
