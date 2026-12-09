import { getNodeDefinition } from '@rayza-flow/core';
import { useQuery } from '@tanstack/react-query';
import { Clock, Plus, Search } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Page } from '@/components/Shell';
import {
  Badge,
  Button,
  EmptyState,
  Icon,
  Input,
  PageHeader,
  Skeleton,
  StatusBadge,
  StatusDot,
  Tabs,
  stagger,
} from '@/components/ui';
import { api } from '@/lib/api';
import { ago, duration, num } from '@/lib/format';
import type { WorkflowSummary } from '@/lib/types';
import { t, tr } from '@/lib/i18n';

function Spark({ data }: { data: number[] }) {
  const max = Math.max(1, ...data);
  return (
    <div className="hidden h-8 items-end gap-[3px] sm:flex">
      {data.map((v, i) => (
        <motion.span
          key={i}
          initial={{ height: 0 }}
          animate={{ height: `${Math.max(6, (v / max) * 100)}%` }}
          transition={{ delay: 0.2 + i * 0.02, duration: 0.5 }}
          className="w-1.5 rounded-sm bg-gradient-to-t from-neon-blue/60 to-neon-cyan"
          style={{ opacity: v ? 1 : 0.25 }}
        />
      ))}
    </div>
  );
}

export default function Workflows() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'paused' | 'draft'>('all');
  const list = useQuery({
    queryKey: ['workflows'],
    queryFn: () => api.get<WorkflowSummary[]>('/workflows'),
  });
  const items = (list.data ?? []).filter(
    (w) =>
      (filter === 'all' || w.status === filter) &&
      (!q || `${w.name} ${w.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase())),
  );
  const count = (s: string) => (list.data ?? []).filter((w) => w.status === s).length;

  return (
    <Page>
      <PageHeader
        eyebrow={t('Build')}
        title={t('Workflows')}
        subtitle={t(
          'Versioned automations. Edit the draft freely; runs always use a published, immutable version.'
        )}
        actions={
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            onClick={() => nav('/templates')}
          >{t('New workflow')}</Button>
        }
      />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <Input
            className="ps-9"
            placeholder={t('Search by name or tag')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Tabs
          value={filter}
          onChange={setFilter}
          className="overflow-x-auto"
          items={[
            { value: 'all', label: t('All'), count: list.data?.length },
            { value: 'active', label: t('Active'), count: count('active') },
            { value: 'paused', label: t('Paused'), count: count('paused') },
            { value: 'draft', label: t('Draft'), count: count('draft') },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {list.isLoading &&
          Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-[214px] rounded-2xl" />
          ))}
        {items.map((w, i) => {
          const trig = w.triggerType ? getNodeDefinition(w.triggerType) : undefined;
          const rate = w.runs7d ? w.succeeded7d / Math.max(1, w.succeeded7d + w.failed7d) : null;
          return (
            <motion.div
              key={w.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={stagger(i, 0.05)}
              whileHover={{ y: -4 }}
              className="min-w-0"
            >
              <Link
                to={`/workflows/${w.id}`}
                className="glass glow-border group block h-full rounded-2xl p-5 transition"
              >
                <div className="flex items-start gap-3">
                  <div
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl"
                    style={{
                      background: `${trig?.accent ?? '#3b82f6'}22`,
                      color: trig?.accent,
                      boxShadow: `inset 0 0 0 1px ${trig?.accent ?? '#3b82f6'}55, 0 0 22px -8px ${trig?.accent}`,
                    }}
                  >
                    <Icon name={trig?.icon ?? 'Workflow'} className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[15px] font-semibold text-white group-hover:text-neon-sky">
                        {w.name}
                      </h3>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-ink-300">{tr(w.description)}</p>
                  </div>
                  <StatusBadge status={w.status} className="shrink-0" />
                </div>
                <div className="mt-4 flex items-end justify-between gap-4">
                  <div className="grid flex-1 grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-ink-400">{t('Runs 7d')}</div>
                      <div className="mt-0.5 font-semibold text-white">{num(w.runs7d)}</div>
                    </div>
                    <div>
                      <div className="text-ink-400">{t('Success')}</div>
                      <div
                        className={`mt-0.5 font-semibold ${rate !== null && rate < 0.97 ? 'text-amber-300' : 'text-emerald-300'}`}
                      >
                        {rate === null ? '—' : `${(rate * 100).toFixed(1)}%`}
                      </div>
                    </div>
                    <div>
                      <div className="text-ink-400">p50</div>
                      <div className="mt-0.5 font-semibold text-white">
                        {w.p50Ms ? duration(w.p50Ms) : '—'}
                      </div>
                    </div>
                  </div>
                  <Spark data={w.spark} />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink-700/50 pt-3 text-[11px] text-ink-400">
                  {w.lastStatus && (
                    <span className="flex items-center gap-1.5">
                      <StatusDot status={w.lastStatus} /> {t('last run {ago}', {
                      ago: ago(w.lastRunAt)
                    })}
                    </span>
                  )}
                  {w.nextFireAt && (
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {t('next {ago}', {
                      ago: ago(w.nextFireAt)
                    })}
                    </span>
                  )}
                  <span>{t('{nodeCount} nodes', {
                      nodeCount: w.nodeCount
                    })}</span>
                  {w.publishedVersion && <Badge tone="cyan">v{w.publishedVersion}</Badge>}
                  {w.tags.slice(0, 3).map((tx) => (
                    <Badge key={tx}>#{tx}</Badge>
                  ))}
                </div>
              </Link>
            </motion.div>
          );
        })}
      </div>
      {list.data && items.length === 0 && (
        <EmptyState
          icon="Workflow"
          title={t('No workflows match')}
          body={t('Try another filter or start from a template.')}
          action={
            <Button variant="primary" onClick={() => nav('/templates')}>{t('Browse templates')}</Button>
          }
        />
      )}
    </Page>
  );
}
