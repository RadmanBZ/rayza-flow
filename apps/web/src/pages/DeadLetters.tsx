import { getNodeDefinition } from '@rayza-flow/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ExternalLink, RotateCcw, SkipForward, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Page } from '@/components/Shell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  JsonView,
  PageHeader,
  Skeleton,
  StatusBadge,
  Tabs,
  stagger,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { ago } from '@/lib/format';
import type { DeadLetter } from '@/lib/types';
import { t, tr } from '@/lib/i18n';

export default function DeadLetters() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState<'open' | 'replayed' | 'discarded'>('open');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['dead-letters', status],
    queryFn: () =>
      api.get<{ items: DeadLetter[]; counts: Record<string, number> }>(
        `/dead-letters?status=${status}`,
      ),
  });
  const refresh = () => {
    setPicked(new Set());
    void qc.invalidateQueries({ queryKey: ['dead-letters'] });
    void qc.invalidateQueries({ queryKey: ['runs'] });
  };
  const replay = useMutation({
    mutationFn: (v: { id: string; fromStart?: boolean; latest?: boolean }) =>
      api.post<{ runId: string }>(`/dead-letters/${v.id}/replay`, {
        fromStart: v.fromStart ?? false,
        latest: v.latest ?? false,
      }),
    onSuccess: (r) => {
      toast.success(t('Replay queued'), {
        description: t('Resuming from the failed step; completed steps are reused.'),
        action: { label: t('Open run'), onClick: () => (window.location.href = `${import.meta.env.BASE_URL}runs/${r.runId}`) },
      });
      refresh();
    },
    onError: (e) => toast.error((e as ApiError).message),
  });
  const bulk = useMutation({
    mutationFn: (v: { kind: 'replay' | 'discard'; ids: string[] }) =>
      api.post<{ results?: unknown[]; discarded?: number }>(`/dead-letters/${v.kind}`, {
        ids: v.ids,
      }),
    onSuccess: (_r, v) => {
      toast.success(
        v.kind === 'replay'
          ? t('{length} runs replayed', {
          length: v.ids.length
        })
          : t(v.ids.length > 1 ? '{length} dead letters discarded' : '{length} dead letter discarded', {
          length: v.ids.length
        }),
      );
      refresh();
    },
  });
  const items = q.data?.items ?? [];
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Page>
      <PageHeader
        eyebrow={t('Operate')}
        title={t('Dead-letter queue')}
        subtitle={t(
          'Runs that exhausted their retries or hit a non-retryable error. Nothing is lost: fix the cause, then replay from the failed step.'
        )}
        actions={
          <Tabs
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPicked(new Set());
            }}
            items={[
              { value: 'open', label: t('Open'), count: q.data?.counts.open },
              { value: 'replayed', label: t('Replayed'), count: q.data?.counts.replayed },
              { value: 'discarded', label: t('Discarded'), count: q.data?.counts.discarded },
            ]}
          />
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          <AnimatePresence>
            {picked.size > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="glass glow-border sticky top-20 z-10 flex items-center gap-3 rounded-2xl px-4 py-3"
              >
                <span className="text-sm text-white">{t('{size} selected', {
                    size: picked.size
                  })}</span>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                  loading={bulk.isPending}
                  onClick={() => bulk.mutate({ kind: 'replay', ids: [...picked] })}
                  className="ms-auto"
                >{t('Replay all')}</Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => bulk.mutate({ kind: 'discard', ids: [...picked] })}
                >{t('Discard')}</Button>
              </motion.div>
            )}
          </AnimatePresence>
          {q.isLoading &&
            Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
          {items.map((d, i) => {
            const def = d.nodeType ? getNodeDefinition(d.nodeType) : undefined;
            const expanded = open === d.id;
            return (
              <Card
                key={d.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={stagger(i, 0.04)}
                className={cn('overflow-hidden', picked.has(d.id) && 'ring-1 ring-neon-sky/60')}
              >
                <div className="flex gap-3 p-4">
                  {status === 'open' && can(me, 'editor') && (
                    <button
                      onClick={() => toggle(d.id)}
                      className={cn(
                        'mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition',
                        picked.has(d.id)
                          ? 'border-neon-sky bg-neon-sky text-ink-950'
                          : 'border-ink-500 hover:border-neon-sky',
                      )}
                      aria-label={t('Select')}
                    >
                      {picked.has(d.id) && <Check className="h-3.5 w-3.5" />}
                    </button>
                  )}
                  <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                    style={{
                      background: `${def?.accent ?? '#fb7185'}1f`,
                      color: def?.accent ?? '#fb7185',
                      boxShadow: `inset 0 0 0 1px ${def?.accent ?? '#fb7185'}44`,
                    }}
                  >
                    <Icon name={def?.icon ?? 'XCircle'} className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/workflows/${d.workflowId}`}
                        className="truncate text-sm font-semibold text-white hover:text-neon-sky"
                      >
                        {d.workflowName}
                      </Link>
                      <span className="text-ink-500">›</span>
                      <span className="text-sm text-ink-200">{d.nodeName ?? t('run')}</span>
                      {d.error.code && (
                        <Badge className="font-mono text-rose-300 ring-rose-500/30">
                          {d.error.code}
                        </Badge>
                      )}
                      {status !== 'open' && <StatusBadge status={d.status} />}
                    </div>
                    <p className="mt-1 text-sm text-rose-200/90">{tr(d.error.message)}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-400">
                      <span>
                        {t(d.attempts === 1 ? '{attempts} attempt' : '{attempts} attempts', {
                          attempts: d.attempts
                        })}
                      </span>
                      <span className="capitalize">{tr(d.trigger)}</span>
                      <span>{t('failed {ago}', {
                          ago: ago(d.createdAt)
                        })}</span>
                      <Link
                        to={`/runs/${d.runId}`}
                        className="flex items-center gap-1 text-neon-sky hover:underline"
                      >{t('run {runId}', {
                          runId: d.runId.slice(0, 8)
                        })} <ExternalLink className="h-3 w-3" />
                      </Link>
                      {d.replayRunId && (
                        <Link
                          to={`/runs/${d.replayRunId}`}
                          className="flex items-center gap-1 text-violet-300 hover:underline"
                        >{t('replay → {replayStatus}', {
                            replayStatus: d.replayStatus ?? 'queued'
                          })}
                        </Link>
                      )}
                    </div>
                  </div>
                  <div className="hidden shrink-0 flex-col items-end gap-2 sm:flex">
                    {status === 'open' && can(me, 'editor') && (
                      <>
                        <Button
                          size="sm"
                          variant="primary"
                          icon={<RotateCcw className="h-3.5 w-3.5" />}
                          loading={replay.isPending && replay.variables?.id === d.id}
                          onClick={() => replay.mutate({ id: d.id })}
                        >{t('Replay')}</Button>
                        <button
                          className="text-[11px] text-ink-300 hover:text-white"
                          onClick={() => setOpen(expanded ? null : d.id)}
                        >{t('More options')} 
                          <ChevronDown
                            className={cn('inline h-3 w-3 transition', expanded && 'rotate-180')}
                          />
                        </button>
                      </>
                    )}
                    {status !== 'open' && (
                      <button
                        className="text-[11px] text-ink-300 hover:text-white"
                        onClick={() => setOpen(expanded ? null : d.id)}
                      >{t('Payload')} 
                        <ChevronDown
                          className={cn('inline h-3 w-3 transition', expanded && 'rotate-180')}
                        />
                      </button>
                    )}
                  </div>
                </div>
                {status === 'open' && can(me, 'editor') && (
                  <div className="flex gap-2 border-t border-ink-700/50 px-4 py-2.5 sm:hidden">
                    <Button
                      size="sm"
                      variant="primary"
                      className="flex-1"
                      icon={<RotateCcw className="h-3.5 w-3.5" />}
                      onClick={() => replay.mutate({ id: d.id })}
                    >{t('Replay')}</Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setOpen(expanded ? null : d.id)}
                    >{t('More')}</Button>
                  </div>
                )}
                <AnimatePresence>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden border-t border-ink-700/50"
                    >
                      <div className="grid gap-3 p-4 md:grid-cols-[1fr_220px]">
                        <JsonView value={d.payload} maxHeight={220} />
                        {status === 'open' && (
                          <div className="space-y-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="w-full"
                              icon={<SkipForward className="h-3.5 w-3.5" />}
                              onClick={() => replay.mutate({ id: d.id, latest: true })}
                            >{t('Replay on latest version')}</Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              className="w-full"
                              icon={<RotateCcw className="h-3.5 w-3.5" />}
                              onClick={() => replay.mutate({ id: d.id, fromStart: true })}
                            >{t('Replay from the start')}</Button>
                            <Button
                              size="sm"
                              variant="danger"
                              className="w-full"
                              icon={<Trash2 className="h-3.5 w-3.5" />}
                              onClick={() => bulk.mutate({ kind: 'discard', ids: [d.id] })}
                            >{t('Discard')}</Button>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </Card>
            );
          })}
          {q.data && items.length === 0 && (
            <Card>
              <EmptyState
                icon="CheckCircle2"
                title={status === 'open' ? t('Queue is clear') : t('Nothing {status}', {
                  status
                })}
                body={
                  status === 'open' ? t('Every failed run has been replayed or discarded.') : undefined
                }
              />
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card glow className="p-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-neon-sky">{t('How replay works')}</div>
            <ol className="mt-3 space-y-3 text-sm text-ink-200">
              {[
                [
                  'Checkpoints are reused',
                  'Steps that already succeeded are copied into the new run, so emails and CRM writes are not repeated.',
                ],
                [
                  'Resume at the failure',
                  'Execution starts at the failed node and continues downstream with the original payload.',
                ],
                [
                  'Pick the version',
                  'Replay on the version that failed, or on the latest published fix.',
                ],
                [
                  'Exactly once',
                  'Each dead letter can be replayed once (idempotency key replay:<id>).',
                ],
              ].map(([title, b], i) => (
                <li key={title} className="flex gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-neon-cyan to-neon-violet text-[11px] font-bold text-white">
                    {i + 1}
                  </span>
                  <span>
                    <span className="font-medium text-white">{tr(title)}.</span>{' '}
                    <span className="text-ink-300">{tr(b)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </Page>
  );
}
