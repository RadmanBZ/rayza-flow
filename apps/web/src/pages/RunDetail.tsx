import { getNodeDefinition } from '@rayza-flow/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowLeft, Ban, Inbox, RotateCcw, Workflow } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { LogStream } from '@/components/LogStream';
import { Page } from '@/components/Shell';
import { Splash } from '@/components/Splash';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Icon,
  JsonView,
  StatusBadge,
  Tabs,
} from '@/components/ui';
import { FlowNode, type FlowNodeT } from '@/editor/FlowNode';
import { api, ApiError } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { dateTime, duration } from '@/lib/format';
import type { RunDetail as R, Step } from '@/lib/types';
import { useRunStream } from '@/lib/useRunStream';
import { TriggerChip } from './Runs';
import { t, tr } from '@/lib/i18n';

const nodeTypes = { flow: FlowNode };
const BAR: Record<string, string> = {
  succeeded: 'from-neon-cyan to-neon-blue',
  failed: 'from-rose-400 to-rose-600',
  retrying: 'from-amber-300 to-amber-500',
  waiting: 'from-amber-300/60 to-amber-500/60',
  running: 'from-neon-cyan to-neon-violet',
  skipped: 'from-ink-600 to-ink-600',
};

function Timeline({
  run,
  onPick,
  picked,
}: {
  run: R;
  onPick: (s: Step) => void;
  picked: string | null;
}) {
  const steps = run.steps.filter((s) => s.startedAt);
  const t0 = Math.min(
    ...steps.map((s) => new Date(s.startedAt!).getTime()),
    new Date(run.createdAt).getTime(),
  );
  const t1 = Math.max(
    ...steps.map((s) => (s.finishedAt ? new Date(s.finishedAt).getTime() : Date.now())),
    t0 + 1,
  );
  const span = t1 - t0;
  return (
    <div className="space-y-1.5 px-5 pb-5">
      {run.steps.map((s, i) => {
        const def = getNodeDefinition(s.nodeType);
        const start = s.startedAt ? new Date(s.startedAt).getTime() - t0 : 0;
        const len = s.startedAt
          ? (s.finishedAt ? new Date(s.finishedAt).getTime() : Date.now()) -
            new Date(s.startedAt).getTime()
          : 0;
        return (
          <button
            key={s.id}
            onClick={() => onPick(s)}
            className={cn(
              'grid w-full grid-cols-[minmax(0,150px)_1fr_64px] items-center gap-3 rounded-lg px-2 py-1.5 text-start transition hover:bg-ink-800/60',
              picked === s.nodeId && 'bg-neon-blue/10 ring-1 ring-neon-blue/30',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span style={{ color: def?.accent }}>
                <Icon name={def?.icon ?? 'Box'} className="h-3.5 w-3.5" />
              </span>
              <span className="truncate text-xs text-ink-100">{s.nodeName}</span>
            </span>
            <span className="relative h-5 rounded-md bg-ink-850">
              {s.status !== 'skipped' && (
                <motion.span
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ delay: 0.1 + i * 0.05, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                  style={{
                    left: `${(start / span) * 100}%`,
                    width: `${Math.max(1.2, (len / span) * 100)}%`,
                    transformOrigin: 'left',
                  }}
                  className={cn(
                    'absolute inset-y-0.5 rounded bg-gradient-to-r shadow-[0_0_12px_-2px_rgb(56_189_248/0.6)]',
                    BAR[s.status],
                  )}
                />
              )}
              {s.attempt > 1 && (
                <span className="absolute end-1 top-1/2 -translate-y-1/2 text-[9px] font-bold text-amber-300">
                  ×{s.attempt}
                </span>
              )}
            </span>
            <span className="text-end font-mono text-[11px] text-ink-300">
              {s.status === 'skipped' ? t('skip') : duration(s.durationMs)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Graph({ run, onPick }: { run: R; onPick: (id: string) => void }) {
  const vertical = typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches;
  const { nodes, edges } = useMemo(() => {
    const by = new Map(run.steps.map((s) => [s.nodeId, s]));
    const nodes: FlowNodeT[] = run.graph.nodes.map((n) => {
      const s = by.get(n.id);
      return {
        id: n.id,
        type: 'flow',
        position: vertical ? { x: n.position.y * 1.3, y: n.position.x * 0.55 } : n.position,
        draggable: false,
        data: {
          type: n.type,
          name: n.name,
          vertical,
          run: s
            ? { status: s.status, attempt: s.attempt, durationMs: s.durationMs, branch: s.branch }
            : { status: 'pending', attempt: 0, durationMs: null, branch: null },
        },
      };
    });
    const edges: Edge[] = run.graph.edges.map((e) => {
      const s = by.get(e.source);
      const live =
        s?.status === 'succeeded' && (!s.branch || s.branch === (e.sourceHandle ?? 'main'));
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? 'main',
        animated: live,
        style: {
          stroke:
            e.sourceHandle === 'false'
              ? '#fb7185'
              : e.sourceHandle === 'true'
                ? '#34d399'
                : '#3b82f6',
          opacity: live ? 1 : 0.25,
          strokeWidth: live ? 2.5 : 2,
        },
      };
    });
    return { nodes, edges };
  }, [run, vertical]);
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.12, maxZoom: 1.2 }}
      nodesConnectable={false}
      nodesDraggable={false}
      onNodeClick={(_, n) => onPick(n.id)}
      proOptions={{ hideAttribution: true }}
      panOnScroll
      zoomOnScroll={false}
    >
      <Background
        variant={BackgroundVariant.Dots}
        gap={24}
        size={1.5}
        color="rgba(110,150,230,0.35)"
      />
    </ReactFlow>
  );
}

export default function RunDetail() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['run', id],
    queryFn: () => api.get<R>(`/runs/${id}`),
    refetchInterval: (x) =>
      x.state.data && ['succeeded', 'failed', 'cancelled'].includes(x.state.data.status)
        ? false
        : 2000,
  });
  const { events, connected } = useRunStream(id);
  const [picked, setPicked] = useState<string | null>(null);
  const [tabPick, setTab] = useState<'output' | 'input' | 'error' | null>(null);

  const cancel = useMutation({
    mutationFn: () => api.post(`/runs/${id}/cancel`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['run', id] }),
    onError: (e) => toast.error((e as ApiError).message),
  });
  const rerun = useMutation({
    mutationFn: () => api.post<{ runId: string }>(`/runs/${id}/rerun`),
    onSuccess: (r) => nav(`/runs/${r.runId}`),
  });

  const run = q.data;
  if (!run) return <Splash inline />;
  const step =
    run.steps.find((s) => s.nodeId === picked) ??
    run.steps.find((s) => s.status === 'failed') ??
    run.steps.at(-1);
  const live = !['succeeded', 'failed', 'cancelled'].includes(run.status);
  const tab =
    tabPick ?? (step?.status === 'failed' || step?.status === 'retrying' ? 'error' : 'output');

  return (
    <Page>
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link
            to="/runs"
            className="mb-3 inline-flex items-center gap-1.5 text-xs text-ink-300 hover:text-white"
          >
            <ArrowLeft className='h-3.5 w-3.5 rtl:-scale-x-100' /> {t('All runs')}</Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-white">{run.workflowName}</h1>
            <StatusBadge status={run.status} />
            {run.replayOf && (
              <Link to={`/runs/${run.replayOf}`}>
                <Badge tone="violet">{t('replay of {replayOf}', {
                    replayOf: run.replayOf.slice(0, 8)
                  })}</Badge>
              </Link>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-400">
            <span className="font-mono text-ink-300">{run.id}</span>
            <TriggerChip trigger={run.trigger} />
            <span>{run.isTest ? t('draft test run') : t('version {version}', {
              version: run.version
            })}</span>
            <span>{t('started {dateTime}', {
                dateTime: dateTime(run.startedAt ?? run.createdAt)
              })}</span>
            <span>{t('duration')} <span className="font-mono text-ink-200">{duration(run.durationMs)}</span>
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon={<Workflow className="h-4 w-4" />}
            onClick={() => nav(`/workflows/${run.workflowId}`)}
          >{t('Open workflow')}</Button>
          {run.deadLetter && run.deadLetter.status === 'open' && (
            <Button
              size="sm"
              variant="danger"
              icon={<Inbox className="h-4 w-4" />}
              onClick={() => nav('/dead-letters')}
            >{t('In dead-letter queue')}</Button>
          )}
          {live && can(me, 'editor') && (
            <Button
              size="sm"
              variant="danger"
              icon={<Ban className="h-4 w-4" />}
              loading={cancel.isPending}
              onClick={() => cancel.mutate()}
            >{t('Cancel')}</Button>
          )}
          {!live && can(me, 'editor') && (
            <Button
              size="sm"
              variant="outline"
              icon={<RotateCcw className="h-4 w-4" />}
              loading={rerun.isPending}
              onClick={() => rerun.mutate()}
            >{t('Run again')}</Button>
          )}
        </div>
      </div>

      {run.error && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-4 rounded-2xl border border-rose-500/30 bg-gradient-to-r from-rose-500/15 to-transparent p-4 text-sm text-rose-100"
        >
          <span className="font-semibold">{t('{nodeName} failed:', {
              nodeName: run.error.nodeName ?? 'Run'
            })}</span>{' '}
          {tr(run.error.message)}
        </motion.div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="h-[420px] overflow-hidden sm:h-[340px] xl:col-span-3">
          <ReactFlowProvider>
            <Graph run={run} onPick={setPicked} />
          </ReactFlowProvider>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title={t('Timeline')} subtitle={t('Step start and duration relative to the run')} />
          <Timeline run={run} onPick={(s) => setPicked(s.nodeId)} picked={step?.nodeId ?? null} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader
            title={step ? step.nodeName : t('Step')}
            subtitle={
              step
                ? t('{label} · attempt {attempt} · {status}', {
                label: tr(getNodeDefinition(step.nodeType)?.label ?? step.nodeType),
                attempt: step.attempt,
                status: tr(step.status)
              })
                : undefined
            }
            action={
              <Tabs
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'output', label: t('Output') },
                  { value: 'input', label: t('Input') },
                  { value: 'error', label: t('Error') },
                ]}
              />
            }
          />
          <div className="px-5 pb-5">
            <JsonView
              value={
                tab === 'output'
                  ? step?.output
                  : tab === 'input'
                    ? (step?.input ?? run.payload)
                    : step?.error
              }
              maxHeight={380}
            />
          </div>
        </Card>
        <Card className="overflow-hidden xl:col-span-3">
          <CardHeader
            title={t('Live log')}
            subtitle={connected ? t('Streaming over SSE') : t('Connecting…')}
            action={
              live ? (
                <span className="flex items-center gap-1.5 text-[11px] text-neon-cyan">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-neon-cyan" /> {t('live')}</span>
              ) : null
            }
          />
          <LogStream events={events} className="h-[420px] py-2" follow={live} />
        </Card>
      </div>
    </Page>
  );
}
