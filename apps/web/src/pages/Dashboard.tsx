import { getNodeDefinition } from '@rayza-flow/core';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Gauge,
  Inbox,
  RotateCw,
  Timer,
  Workflow,
} from 'lucide-react';
import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Page } from '@/components/Shell';
import { Card, CardHeader, Icon, PageHeader, Skeleton, Tabs, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { ago, compact, duration, num, pct } from '@/lib/format';
import { useLiveFeed, type RunNotice } from '@/lib/live';
import type { Dashboard as D } from '@/lib/types';
import { t, tr } from '@/lib/i18n';

function CountUp({
  value,
  format = (n: number) => num(Math.round(n)),
}: {
  value: number;
  format?: (n: number) => string;
}) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    const c = animate(mv, value, { duration: 1.1, ease: [0.22, 1, 0.36, 1] });
    return c.stop;
  }, [mv, value]);
  return <motion.span>{text}</motion.span>;
}

function Delta({
  now,
  prev,
  invert,
  asPct,
}: {
  now: number;
  prev: number;
  invert?: boolean;
  asPct?: boolean;
}) {
  if (!prev) return null;
  const change = asPct ? (now - prev) * 100 : ((now - prev) / prev) * 100;
  const good = invert ? change <= 0 : change >= 0;
  const Arrow = change >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
        good ? 'bg-emerald-400/10 text-emerald-300' : 'bg-rose-500/10 text-rose-300',
      )}
    >
      <Arrow className="h-3 w-3" />
      {Math.abs(change).toFixed(1)}
      {asPct ? t('pt') : '%'}
    </span>
  );
}

function Kpi({
  i,
  icon: I,
  label,
  children,
  foot,
  tone,
}: {
  i: number;
  icon: typeof Activity;
  label: string;
  children: React.ReactNode;
  foot?: React.ReactNode;
  tone: string;
}) {
  return (
    <Card
      glow
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={stagger(i, 0.06)}
      whileHover={{ y: -3 }}
      className="relative overflow-hidden p-4"
    >
      <div
        className={cn(
          'pointer-events-none absolute -end-8 -top-10 h-28 w-28 rounded-full opacity-40 blur-2xl',
          tone,
        )}
      />
      <div className="relative flex items-center justify-between">
        <span className="text-xs font-medium text-ink-300">{label}</span>
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-ink-800/80 ring-1 ring-ink-600/50">
          <I className="h-4 w-4 text-neon-sky" />
        </div>
      </div>
      <div className="relative mt-3 text-[26px] font-semibold tracking-tight text-white">
        {children}
      </div>
      <div className="relative mt-1 flex items-center gap-2 text-[11px] text-ink-400">{foot}</div>
    </Card>
  );
}

const tooltipStyle = {
  contentStyle: {
    background: 'rgba(7,16,41,0.95)',
    border: '1px solid rgba(90,120,200,0.3)',
    borderRadius: 12,
    fontSize: 12,
    color: '#e3e9f7',
    boxShadow: '0 10px 30px -10px #000',
  },
  labelStyle: { color: '#8a9bc4', marginBottom: 4 },
  cursor: { stroke: 'rgba(56,189,248,0.35)', strokeWidth: 1 },
};

const DONUT = ['#38bdf8', '#8b5cf6', '#22d3ee', '#f472b6'];

function greeting() {
  const h = new Date().getHours();
  return t(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
}

export default function Dashboard() {
  const { me } = useAuth();
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const q = useQuery({
    queryKey: ['dashboard', days],
    queryFn: () => api.get<D>(`/dashboard?days=${days}`),
    refetchInterval: 15_000,
  });
  const [feed, setFeed] = useState<(RunNotice & { at: number })[]>([]);
  useLiveFeed((n) =>
    setFeed((f) => [{ ...n, at: Date.now() }, ...f.filter((x) => x.runId !== n.runId)].slice(0, 7)),
  );
  const d = q.data;

  return (
    <Page>
      <PageHeader
        eyebrow={t('Operations overview')}
        title={
          <>
            {greeting()}{t(', ')}<span className="text-gradient">{me?.name.split(' ')[0]}</span>
          </>
        }
        subtitle={t('Throughput, reliability and queue health across every workflow.')}
        actions={
          <Tabs
            value={days}
            onChange={setDays}
            items={[
              { value: '1', label: '24h' },
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
            ]}
          />
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
        {!d ? (
          Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-[126px] rounded-2xl" />
          ))
        ) : (
          <>
            <Kpi
              i={0}
              icon={Activity}
              label={t('Runs')}
              tone="bg-neon-blue"
              foot={
                <>
                  <Delta now={d.kpis.runs} prev={d.kpis.runsPrev} /> {t('vs previous')}</>
              }
            >
              <CountUp value={d.kpis.runs} />
            </Kpi>
            <Kpi
              i={1}
              icon={CheckCircle2}
              label={t('Success rate')}
              tone="bg-emerald-500"
              foot={
                <>
                  <Delta now={d.kpis.successRate} prev={d.kpis.successRatePrev} asPct />{' '}
                  {t('{num} failed', {
                    num: num(d.kpis.failed)
                  })}</>
              }
            >
              <CountUp value={d.kpis.successRate * 100} format={(n) => `${n.toFixed(1)}%`} />
            </Kpi>
            <Kpi
              i={2}
              icon={Timer}
              label={t('p95 duration')}
              tone="bg-neon-cyan"
              foot={<>p50 {duration(d.kpis.p50Ms)}</>}
            >
              {duration(d.kpis.p95Ms)}
            </Kpi>
            <Kpi
              i={3}
              icon={RotateCw}
              label={t('Retries absorbed')}
              tone="bg-amber-500"
              foot={t('failures healed by backoff')}
            >
              <CountUp value={d.kpis.retries} />
            </Kpi>
            <Kpi
              i={4}
              icon={Inbox}
              label={t('Dead letters')}
              tone="bg-rose-500"
              foot={
                <Link to="/dead-letters" className="text-neon-sky hover:underline">{t('Review queue →')}</Link>
              }
            >
              <span className={d.kpis.openDeadLetters ? 'text-rose-300' : ''}>
                <CountUp value={d.kpis.openDeadLetters} />
              </span>
            </Kpi>
            <Kpi
              i={5}
              icon={Workflow}
              label={t('Active workflows')}
              tone="bg-neon-violet"
              foot={<>{t('{totalWorkflows} total', {
                  totalWorkflows: d.kpis.totalWorkflows
                })}</>}
            >
              <CountUp value={d.kpis.activeWorkflows} />
            </Kpi>
          </>
        )}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={stagger(2)}
          className="xl:col-span-2"
        >
          <CardHeader
            icon={<Activity className="h-4 w-4" />}
            title={t('Throughput')}
            subtitle={t('Runs per {bucket}, by outcome', {
              bucket: tr(d?.bucket ?? 'day')
            })}
            action={
              <div className="hidden items-center gap-4 text-[11px] text-ink-300 sm:flex">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-neon-sky" />{t('Succeeded')}</span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />{t('Failed')}</span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-violet-400" />{t('Replayed')}</span>
              </div>
            }
          />
          <div className="h-[280px] px-2 pb-4">
            {!d ? (
              <Skeleton className="mx-3 h-full" />
            ) : (
              <ResponsiveContainer>
                <AreaChart data={d.series} margin={{ left: -10, right: 12, top: 8 }}>
                  <defs>
                    <linearGradient id="gOk" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#38bdf8" stopOpacity={0.55} />
                      <stop offset="1" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gFail" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#fb7185" stopOpacity={0.5} />
                      <stop offset="1" stopColor="#fb7185" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gStroke" x1="0" x2="1">
                      <stop offset="0" stopColor="#22d3ee" />
                      <stop offset="1" stopColor="#8b5cf6" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(90,120,200,0.1)" vertical={false} />
                  <XAxis
                    dataKey="at"
                    tickFormatter={(v: string) =>
                      new Date(v).toLocaleDateString(
                        'en-GB',
                        d.bucket === 'hour'
                          ? { hour: '2-digit' }
                          : { day: '2-digit', month: 'short' },
                      )
                    }
                    tick={{ fill: '#5a6f9f', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={{ fill: '#5a6f9f', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                  />
                  <Tooltip
                    {...tooltipStyle}
                    labelFormatter={(v) =>
                      new Date(String(v)).toLocaleString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="succeeded"
                    name={t('Succeeded')}
                    stroke="url(#gStroke)"
                    strokeWidth={2.5}
                    fill="url(#gOk)"
                    animationDuration={1200}
                  />
                  <Area
                    type="monotone"
                    dataKey="failed"
                    name={t('Failed')}
                    stroke="#fb7185"
                    strokeWidth={2}
                    fill="url(#gFail)"
                    animationDuration={1400}
                  />
                  <Area
                    type="monotone"
                    dataKey="replayed"
                    name={t('Replayed')}
                    stroke="#a78bfa"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    fill="transparent"
                    animationDuration={1600}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={stagger(3)}
        >
          <CardHeader
            icon={<Gauge className="h-4 w-4" />}
            title={t('Queue & workers')}
            subtitle={t('Postgres-backed, SKIP LOCKED')}
            action={
              <Link to="/workers" className="text-xs text-neon-sky hover:underline">{t('Details')}</Link>
            }
          />
          <div className="px-5 pb-5">
            <div className="grid grid-cols-3 gap-2">
              {[
                { l: 'Ready', v: d?.queue.ready, c: 'from-neon-cyan/30' },
                { l: 'Running', v: d?.queue.running, c: 'from-neon-blue/30' },
                { l: 'Scheduled', v: d?.queue.scheduled, c: 'from-neon-violet/30' },
              ].map((x) => (
                <div
                  key={x.l}
                  className={cn(
                    'rounded-xl bg-gradient-to-b to-transparent p-3 ring-1 ring-ink-600/40',
                    x.c,
                  )}
                >
                  <div className="text-[11px] text-ink-300">{tr(x.l)}</div>
                  <div className="mt-1 text-xl font-semibold text-white">{x.v ?? '–'}</div>
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-2">
              {(d?.workers ?? []).slice(0, 3).map((w) => (
                <div
                  key={w.id}
                  className="flex items-center gap-3 rounded-xl bg-ink-850/70 px-3 py-2.5 ring-1 ring-ink-700/60"
                >
                  <div className="relative grid h-8 w-8 place-items-center rounded-lg bg-emerald-400/10 ring-1 ring-emerald-400/30">
                    <Cpu className="h-4 w-4 text-emerald-300" />
                    <span className="absolute -end-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-ink-900 animate-pulse-ring" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-xs text-ink-100">{w.id}</div>
                    <div className="text-[11px] text-ink-400">
                      {t('{concurrency} slots · {num} runs · beat', {
                        concurrency: w.concurrency,
                        num: num(w.runsProcessed)
                      })} 
                      {ago(w.lastHeartbeatAt)}
                    </div>
                  </div>
                </div>
              ))}
              {d && d.workers.length === 0 && (
                <div className="rounded-xl border border-dashed border-amber-400/40 p-3 text-xs text-amber-200">{t('No live workers. Start one with')} <span className="font-mono">pnpm dev</span>.
                                  </div>
              )}
            </div>
            <div className="mt-4">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-ink-400">{t('Live activity')}</div>
              <div className="space-y-1.5">
                {feed.length === 0 && <div className="text-xs text-ink-400">{t('Waiting for runs…')}</div>}
                {feed.map((f) => (
                  <motion.div
                    key={f.runId + f.status}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                  >
                    <Link
                      to={`/runs/${f.runId}`}
                      className="flex items-center justify-between rounded-lg px-2 py-1 text-xs hover:bg-ink-800/60"
                    >
                      <span className="font-mono text-ink-300">{f.runId.slice(0, 8)}</span>
                      <span
                        className={cn(
                          'capitalize',
                          f.status === 'failed'
                            ? 'text-rose-300'
                            : f.status === 'succeeded'
                              ? 'text-emerald-300'
                              : 'text-neon-cyan',
                        )}
                      >
                        {tr(f.status)}
                      </span>
                    </Link>
                  </motion.div>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={stagger(4)}
        >
          <CardHeader
            icon={<Workflow className="h-4 w-4" />}
            title={t('Busiest workflows')}
            subtitle={t('Runs and failure rate')}
          />
          <div className="space-y-3 px-5 pb-5">
            {!d
              ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-9" />)
              : d.byWorkflow.map((w, i) => {
                  const max = d.byWorkflow[0]?.runs || 1;
                  return (
                    <Link key={w.id} to={`/workflows/${w.id}`} className="block">
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="truncate text-ink-100">{w.name}</span>
                        <span className="shrink-0 text-ink-300">
                          {compact(w.runs)} ·{' '}
                          <span
                            className={
                              w.failed / w.runs > 0.03 ? 'text-rose-300' : 'text-emerald-300'
                            }
                          >
                            {pct(1 - w.failed / Math.max(1, w.runs))}
                          </span>
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-ink-800">
                        <motion.div
                          className="h-full rounded-full bg-gradient-to-r from-neon-cyan via-neon-blue to-neon-violet"
                          initial={{ width: 0 }}
                          animate={{ width: `${(w.runs / max) * 100}%` }}
                          transition={{
                            duration: 0.9,
                            delay: 0.2 + i * 0.06,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                        />
                      </div>
                    </Link>
                  );
                })}
          </div>
        </Card>

        <Card
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={stagger(5)}
        >
          <CardHeader
            icon={<Timer className="h-4 w-4" />}
            title={t('Node latency')}
            subtitle={t('Average step time and retries by node type')}
          />
          <div className="h-[250px] px-2 pb-4">
            {!d ? (
              <Skeleton className="mx-3 h-full" />
            ) : (
              <ResponsiveContainer>
                <BarChart
                  data={d.byNode
                    .filter((n) => !n.type.startsWith('trigger.') && n.type !== 'flow.delay')
                    .map((n) => ({ ...n, label: tr(getNodeDefinition(n.type)?.label ?? n.type) }))}
                  layout="vertical"
                  margin={{ left: 8, right: 16 }}
                >
                  <defs>
                    <linearGradient id="gBar" x1="0" x2="1">
                      <stop offset="0" stopColor="#3b82f6" />
                      <stop offset="1" stopColor="#22d3ee" />
                    </linearGradient>
                  </defs>
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={96}
                    tick={{ fill: '#b9c5e2', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    {...tooltipStyle}
                    cursor={{ fill: 'rgba(59,130,246,0.08)' }}
                    formatter={(v, name) => (name === 'avgMs' ? duration(Number(v)) : v)}
                  />
                  <Bar
                    dataKey="avgMs"
                    name={t('avgMs')}
                    fill="url(#gBar)"
                    radius={[0, 8, 8, 0]}
                    barSize={12}
                    animationDuration={1100}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={stagger(6)}
          className="lg:col-span-2 xl:col-span-1"
        >
          <CardHeader
            icon={<Activity className="h-4 w-4" />}
            title={t('Triggers')}
            subtitle={t('Where runs come from')}
          />
          <div className="flex items-center gap-4 px-5 pb-5">
            <div className="relative h-[170px] w-[170px] shrink-0">
              {d && (
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={d.triggers}
                      dataKey="runs"
                      nameKey="trigger"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={3}
                      stroke="none"
                      animationDuration={1100}
                    >
                      {d.triggers.map((_, i) => (
                        <Cell key={i} fill={DONUT[i % DONUT.length]} />
                      ))}
                    </Pie>
                    <Tooltip {...tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              )}
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                <div>
                  <div className="text-lg font-semibold text-white">
                    {d ? compact(d.kpis.runs) : '–'}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-ink-400">{t('runs')}</div>
                </div>
              </div>
            </div>
            <div className="flex-1 space-y-2">
              {d?.triggers.map((tx, i) => (
                <div key={tx.trigger} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 capitalize text-ink-200">
                    <span
                      className="h-2.5 w-2.5 rounded-sm"
                      style={{ background: DONUT[i % DONUT.length] }}
                    />
                    {tr(tx.trigger)}
                  </span>
                  <span className="font-mono text-ink-300">{num(tx.runs)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <Card
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={stagger(7)}
        className="mt-4"
      >
        <CardHeader
          icon={<AlertTriangle className="h-4 w-4" />}
          title={t('Recent failures')}
          subtitle={t('Each one is parked in the dead-letter queue until replayed or discarded')}
          action={
            <Link to="/dead-letters" className="text-xs text-neon-sky hover:underline">{t('Open queue')}</Link>
          }
        />
        <div className="divide-y divide-ink-700/50 px-2 pb-2">
          {(d?.recentFailures ?? []).map((f) => (
            <Link
              key={f.id}
              to={`/runs/${f.id}`}
              className="flex items-center gap-3 rounded-xl px-3 py-3 transition hover:bg-ink-800/50"
            >
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-rose-500/10 ring-1 ring-rose-500/30">
                <Icon name="XCircle" className="h-4 w-4 text-rose-300" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-white">{f.workflowName}</div>
                <div className="truncate text-xs text-ink-400">
                  {f.error?.nodeName && <span className="text-ink-200">{f.error.nodeName}: </span>}
                  {tr(f.error?.message)}
                </div>
              </div>
              <span className="shrink-0 text-xs text-ink-400">{ago(f.createdAt)}</span>
            </Link>
          ))}
        </div>
      </Card>
    </Page>
  );
}
