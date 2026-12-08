import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { CalendarClock, MousePointerClick, RotateCcw, Webhook } from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useSearchParams } from 'react-router';
import { Page } from '@/components/Shell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
} from '@/components/ui';
import { api } from '@/lib/api';
import { ago, duration, shortId } from '@/lib/format';
import type { RunListItem, WorkflowSummary } from '@/lib/types';

const TRIGGER_ICON = {
  webhook: Webhook,
  cron: CalendarClock,
  manual: MousePointerClick,
  replay: RotateCcw,
};

export function TriggerChip({ trigger }: { trigger: RunListItem['trigger'] }) {
  const I = TRIGGER_ICON[trigger];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs capitalize text-ink-300">
      <I className="h-3.5 w-3.5 text-ink-400" />
      {trigger}
    </span>
  );
}

function StepBar({ r }: { r: RunListItem }) {
  return (
    <div className="flex items-center gap-2 text-[11px] text-ink-400">
      <span>{r.steps} steps</span>
      {r.attempts > 0 && (
        <Badge className="!py-0 text-amber-300 ring-amber-400/30">
          {r.attempts} retr{r.attempts === 1 ? 'y' : 'ies'}
        </Badge>
      )}
    </div>
  );
}

export default function Runs() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const workflowId = sp.get('workflowId') ?? '';
  const trigger = sp.get('trigger') ?? '';
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(sp);
    if (v) next.set(k, v);
    else next.delete(k);
    setSp(next, { replace: true });
  };
  const wfs = useQuery({
    queryKey: ['workflows'],
    queryFn: () => api.get<WorkflowSummary[]>('/workflows'),
  });
  const qs = new URLSearchParams({
    ...(status && { status }),
    ...(workflowId && { workflowId }),
    ...(trigger && { trigger }),
  }).toString();
  const runs = useInfiniteQuery({
    queryKey: ['runs', qs],
    queryFn: ({ pageParam }) =>
      api.get<{ items: RunListItem[]; nextCursor: string | null }>(
        `/runs?limit=40&${qs}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: '',
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    refetchInterval: 20_000,
  });
  const items = runs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Page>
      <PageHeader
        eyebrow="Operate"
        title="Runs"
        subtitle="Every execution with its trigger, version, retries and timing. Updates live as workers report in."
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Tabs
          value={status || 'all'}
          onChange={(v) => set('status', v === 'all' ? '' : v)}
          className="overflow-x-auto"
          items={[
            { value: 'all', label: 'All' },
            { value: 'running', label: 'Running' },
            { value: 'waiting', label: 'Waiting' },
            { value: 'succeeded', label: 'Succeeded' },
            { value: 'failed', label: 'Failed' },
          ]}
        />
        <div className="grid grid-cols-2 gap-2 lg:ml-auto lg:w-[460px]">
          <Select
            value={workflowId}
            onChange={(e) => set('workflowId', e.target.value)}
            aria-label="Workflow"
          >
            <option value="">All workflows</option>
            {wfs.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
          <Select
            value={trigger}
            onChange={(e) => set('trigger', e.target.value)}
            aria-label="Trigger"
          >
            <option value="">Any trigger</option>
            <option value="webhook">Webhook</option>
            <option value="cron">Schedule</option>
            <option value="manual">Manual</option>
            <option value="replay">Replay</option>
          </Select>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden grid-cols-[1.1fr_2fr_1fr_1fr_1fr_0.8fr] gap-4 border-b border-ink-700/60 px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-ink-400 md:grid">
          <span>Status</span>
          <span>Workflow</span>
          <span>Trigger</span>
          <span>Started</span>
          <span>Duration</span>
          <span className="text-right">Run</span>
        </div>
        {runs.isLoading && (
          <div className="space-y-2 p-4">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        <div className="divide-y divide-ink-700/40">
          {items.map((r, i) => (
            <motion.div
              key={r.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: Math.min(i, 20) * 0.015 }}
            >
              <Link
                to={`/runs/${r.id}`}
                className="group block px-4 py-3 transition hover:bg-gradient-to-r hover:from-neon-blue/10 hover:to-transparent md:grid md:grid-cols-[1.1fr_2fr_1fr_1fr_1fr_0.8fr] md:items-center md:gap-4 md:px-5"
              >
                <div className="flex items-center justify-between md:block">
                  <StatusBadge status={r.status} />
                  <span className="text-xs text-ink-400 md:hidden">{ago(r.createdAt)}</span>
                </div>
                <div className="mt-2 min-w-0 md:mt-0">
                  <div className="truncate text-sm font-medium text-white group-hover:text-neon-sky">
                    {r.workflowName}
                  </div>
                  <div className="flex items-center gap-2">
                    {r.error ? (
                      <span className="truncate text-xs text-rose-300/90">
                        {r.error.nodeName ? `${r.error.nodeName}: ` : ''}
                        {r.error.message}
                      </span>
                    ) : (
                      <StepBar r={r} />
                    )}
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-3 md:mt-0 md:block">
                  <TriggerChip trigger={r.trigger} />
                  <div className="text-[11px] text-ink-500">
                    {r.isTest ? 'draft test' : `v${r.version}`}
                  </div>
                </div>
                <div className="hidden text-xs text-ink-300 md:block">{ago(r.createdAt)}</div>
                <div className="hidden font-mono text-xs text-ink-200 md:block">
                  {duration(r.durationMs)}
                </div>
                <div className="hidden text-right font-mono text-xs text-ink-400 md:block">
                  {shortId(r.id)}
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
        {runs.data && items.length === 0 && (
          <EmptyState
            icon="Inbox"
            title="No runs yet"
            body="Trigger a workflow, or relax the filters."
          />
        )}
        {runs.hasNextPage && (
          <div className="border-t border-ink-700/50 p-3 text-center">
            <Button
              variant="ghost"
              size="sm"
              loading={runs.isFetchingNextPage}
              onClick={() => runs.fetchNextPage()}
            >
              Load more
            </Button>
          </div>
        )}
      </Card>
    </Page>
  );
}
