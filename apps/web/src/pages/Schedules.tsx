import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Globe2 } from 'lucide-react';
import { Link } from 'react-router';
import { Page } from '@/components/Shell';
import {
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
  StatusDot,
  Toggle,
  stagger,
} from '@/components/ui';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { ago, dateTime, duration } from '@/lib/format';
import { t } from '@/lib/i18n';

interface Schedule {
  workflowId: string;
  workflowName: string;
  workflowStatus: string;
  cron: string;
  timezone: string;
  nextFireAt: string;
  lastFiredAt: string | null;
  enabled: boolean;
  upcoming: string[];
  lastRun: { id: string; status: string; createdAt: string; durationMs: number | null } | null;
  recent: string[];
}

function describe(cron: string): string {
  const [m, h, dom, , dow] = cron.split(/\s+/);
  if (m?.startsWith('*/')) return t('Every {minutes} minutes', { minutes: m.slice(2) });
  const time =
    h && m && /^\d+$/.test(h) && /^\d+$/.test(m)
      ? `${h.padStart(2, '0')}:${m.padStart(2, '0')}`
      : null;
  if (time && dow === '1-5') return t('Weekdays at {time}', { time });
  if (time && dow === '1') return t('Mondays at {time}', { time });
  if (time && dom === '*' && dow === '*') return t('Daily at {time}', { time });
  return cron;
}

export default function Schedules() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['schedules'],
    queryFn: () => api.get<Schedule[]>('/schedules'),
    refetchInterval: 30_000,
  });
  const toggle = useMutation({
    mutationFn: (id: string) => api.post(`/schedules/${id}/toggle`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['schedules'] }),
  });
  return (
    <Page>
      <PageHeader
        eyebrow={t('Operate')}
        title={t('Schedules')}
        subtitle={t(
          'Cron triggers, evaluated in each workflow\'s time zone. Every tick creates exactly one run, no matter how many workers are up.'
        )}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {q.isLoading &&
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}
        {q.data?.map((s, i) => (
          <Card
            key={s.workflowId}
            glow
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={stagger(i)}
            className="p-5"
          >
            <div className="flex items-start gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/30">
                <CalendarClock className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <Link
                  to={`/workflows/${s.workflowId}`}
                  className="block truncate font-semibold text-white hover:text-neon-sky"
                >
                  {s.workflowName}
                </Link>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-300">
                  <span className="rounded-md bg-ink-800 px-1.5 py-0.5 font-mono text-violet-200">
                    {s.cron}
                  </span>
                  <span>{describe(s.cron)}</span>
                  <span className="flex items-center gap-1 text-ink-400">
                    <Globe2 className="h-3 w-3" />
                    {s.timezone}
                  </span>
                </div>
              </div>
              {can(me, 'editor') && (
                <Toggle
                  checked={s.enabled}
                  onChange={() => toggle.mutate(s.workflowId)}
                  label={t('Enabled')}
                />
              )}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4">
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{t('Next ticks')}</div>
                <div className="space-y-1">
                  {s.upcoming.slice(0, 4).map((u, k) => (
                    <div key={u} className="flex items-center gap-2 text-xs">
                      <span
                        className={
                          k === 0
                            ? 'h-1.5 w-1.5 rounded-full bg-neon-cyan shadow-[0_0_8px_rgb(34_211_238)]'
                            : 'h-1.5 w-1.5 rounded-full bg-ink-500'
                        }
                      />
                      <span className="font-mono text-ink-200">{dateTime(u)}</span>
                      {k === 0 && <span className="text-neon-cyan">{ago(u)}</span>}
                    </div>
                  ))}
                  {!s.upcoming.length && <div className="text-xs text-amber-300">{t('Paused')}</div>}
                </div>
              </div>
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{t('Recent runs')}</div>
                <div className="flex gap-1">
                  {s.recent.map((r, k) => (
                    <StatusDot key={k} status={r} className="h-3 w-3 rounded-sm" />
                  ))}
                </div>
                {s.lastRun && (
                  <Link
                    to={`/runs/${s.lastRun.id}`}
                    className="mt-2 block text-xs text-ink-300 hover:text-white"
                  >{t('Last {ago} · {duration}', {
                      ago: ago(s.lastRun.createdAt),
                      duration: duration(s.lastRun.durationMs)
                    })}
                  </Link>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {q.data?.length === 0 && (
        <EmptyState
          icon="Clock"
          title={t('No schedules')}
          body={t('Add a Schedule trigger to a workflow and publish it.')}
        />
      )}
    </Page>
  );
}
