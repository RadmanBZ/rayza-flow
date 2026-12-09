import {
  getNodeDefinition,
  isTrigger,
  validateGraph,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowNode,
} from '@rayza-flow/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addEdge,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  Check,
  CloudUpload,
  History,
  Loader2,
  PanelLeft,
  PanelRight,
  Play,
  Rocket,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Splash } from '@/components/Splash';
import { Button, StatusBadge, Toggle } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import type { RunDetail, WorkflowDetail } from '@/lib/types';
import { FlowNode, type FlowNodeT } from './FlowNode';
import { NodeInspector, WorkflowInspector } from './Inspector';
import { Palette } from './Palette';
import { RunPanel } from './RunPanel';
import { t } from '@/lib/i18n';
import { LangSwitch } from '@/components/LangSwitch';

const nodeTypes = { flow: FlowNode };

/** Phones get a top-to-bottom layout: positions are transposed for display only. */
const VX = 1.3;
const VY = 0.55;
const toView = (p: { x: number; y: number }, vertical: boolean) =>
  vertical ? { x: p.y * VX, y: p.x * VY } : p;
const fromView = (p: { x: number; y: number }, vertical: boolean) =>
  vertical ? { x: p.y / VY, y: p.x / VX } : p;

function useVertical() {
  const [v] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches,
  );
  return v;
}

function toFlow(g: WorkflowGraph, vertical: boolean): { nodes: FlowNodeT[]; edges: Edge[] } {
  return {
    nodes: g.nodes.map((n) => ({
      id: n.id,
      type: 'flow',
      position: toView(n.position, vertical),
      data: { type: n.type, name: n.name, disabled: n.disabled, vertical },
    })),
    edges: g.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? 'main',
      animated: true,
      style: edgeStyle(e.sourceHandle),
    })),
  };
}

function edgeStyle(handle?: string | null) {
  if (handle === 'true') return { stroke: '#34d399' };
  if (handle === 'false') return { stroke: '#fb7185' };
  return { stroke: '#3b82f6' };
}

let seq = 0;
const newId = (type: string) =>
  `${type.split('.').pop()}_${Date.now().toString(36)}${(seq++).toString(36)}`;

function Editor({ wf }: { wf: WorkflowDetail }) {
  const { me } = useAuth();
  const editable = can(me, 'editor');
  const qc = useQueryClient();
  const nav = useNavigate();
  const rf = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const vertical = useVertical();
  const initial = useMemo(() => toFlow(wf.graph, vertical), [wf.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNodeT>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges);
  const [model, setModel] = useState<Record<string, WorkflowNode>>(() =>
    Object.fromEntries(wf.graph.nodes.map((n) => [n.id, n])),
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const [runId, setRunId] = useState<string | null>(null);
  const [panel, setPanel] = useState<'palette' | 'inspector' | null>(null);
  const [showRun, setShowRun] = useState(false);
  const [name, setName] = useState(wf.name);

  // Assemble the domain graph from React Flow state + node params.
  const graph: WorkflowGraph = useMemo(
    () => ({
      nodes: nodes
        .map((n) => {
          const p = fromView(n.position, vertical);
          return { ...model[n.id]!, position: { x: Math.round(p.x), y: Math.round(p.y) } };
        })
        .filter((n) => n.type),
      edges: edges.map<WorkflowEdge>((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle && e.sourceHandle !== 'main' ? e.sourceHandle : null,
      })),
    }),
    [nodes, edges, model, vertical],
  );
  const graphKey = JSON.stringify(graph);
  // Keyed on the serialised graph: decorating nodes must not re-trigger validation.
  const issues = useMemo(() => validateGraph(graph), [graphKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const errors = issues.filter((i) => i.level === 'error');

  const run = useQuery({
    queryKey: ['run', runId],
    queryFn: () => api.get<RunDetail>(`/runs/${runId}`),
    enabled: !!runId,
    refetchInterval: (q) =>
      q.state.data && ['succeeded', 'failed', 'cancelled'].includes(q.state.data.status)
        ? false
        : 1500,
  });

  // Decorate nodes with validation and live run state.
  useEffect(() => {
    const byNode = new Map(run.data?.steps.map((s) => [s.nodeId, s]));
    setNodes((ns) =>
      ns.map((n) => {
        const m = model[n.id];
        const issue = issues.find((i) => i.nodeId === n.id);
        const s = byNode.get(n.id);
        const def = m && getNodeDefinition(m.type);
        const subtitle =
          m?.type === 'trigger.cron'
            ? String(m.params.cron ?? '')
            : m?.type === 'http.request'
              ? `${String(m.params.method ?? 'GET')} ${String(m.params.url ?? '')
                  .replace(/^https?:\/\//, '')
                  .slice(0, 26)}`
              : m?.type === 'rayza.crm' || m?.type === 'rayza.erp'
                ? String(
                    def?.fields
                      .find((f) => f.key === 'action')
                      ?.options?.find(
                        (o) =>
                          o.value ===
                          (m.params.action ?? def?.fields.find((f) => f.key === 'action')?.default),
                      )?.label ?? '',
                  )
                : undefined;
        return {
          ...n,
          data: {
            type: m?.type ?? n.data.type,
            name: m?.name ?? n.data.name,
            disabled: m?.disabled,
            vertical,
            issue: issue?.level,
            subtitle,
            run: s
              ? { status: s.status, attempt: s.attempt, durationMs: s.durationMs, branch: s.branch }
              : undefined,
          },
        };
      }),
    );
    setEdges((es) =>
      es.map((e) => {
        const s = byNode.get(e.source);
        const live =
          s?.status === 'succeeded' && (!s.branch || s.branch === (e.sourceHandle ?? 'main'));
        const dead =
          run.data && (!s || s.status === 'skipped' || (s.branch && s.branch !== e.sourceHandle));
        return {
          ...e,
          animated: !run.data || live,
          style: {
            ...edgeStyle(e.sourceHandle),
            opacity: dead ? 0.25 : 1,
            strokeWidth: live ? 3 : 2,
          },
        };
      }),
    );
  }, [model, graphKey, run.data, setNodes, setEdges]); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave the draft.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!editable) return;
    setSaveState('dirty');
    const tx = setTimeout(async () => {
      setSaveState('saving');
      try {
        await api.put(`/workflows/${wf.id}`, {
          graph,
          name: name.trim().length >= 2 ? name.trim() : undefined,
        });
        setSaveState('saved');
        void qc.invalidateQueries({ queryKey: ['workflows'] });
      } catch (e) {
        setSaveState('dirty');
        toast.error(e instanceof ApiError ? e.message : t('Save failed'));
      }
    }, 700);
    return () => clearTimeout(tx);
  }, [graphKey, name]); // eslint-disable-line react-hooks/exhaustive-deps

  const addNode = useCallback(
    (type: string, position?: { x: number; y: number }) => {
      if (isTrigger(type) && Object.values(model).some((n) => isTrigger(n.type))) {
        toast.error(t('A workflow has exactly one trigger'));
        return;
      }
      const def = getNodeDefinition(type)!;
      const id = newId(type);
      const params = Object.fromEntries(
        def.fields.filter((f) => f.default !== undefined).map((f) => [f.key, f.default]),
      );
      let nameBase = def.label;
      let i = 2;
      while (Object.values(model).some((n) => n.name === nameBase))
        nameBase = `${def.label} ${i++}`;
      const pos =
        position ??
        (() => {
          const last = nodes.at(-1)?.position ?? { x: 0, y: 0 };
          return vertical
            ? { x: last.x, y: Math.max(0, ...nodes.map((n) => n.position.y)) + 165 }
            : { x: Math.max(0, ...nodes.map((n) => n.position.x)) + 300, y: last.y };
        })();
      setModel((m) => ({
        ...m,
        [id]: { id, type, name: nameBase, position: fromView(pos, vertical), params },
      }));
      setNodes((ns) => [
        ...ns,
        { id, type: 'flow', position: pos, data: { type, name: nameBase, vertical } },
      ]);
      // Click-to-add connects from the selected (or last) node.
      const from = selected ?? nodes.at(-1)?.id;
      if (!position && from && !isTrigger(type)) {
        const fromDef = getNodeDefinition(model[from]?.type ?? '');
        const handle = fromDef?.outputs[0] ?? 'main';
        setEdges((es) => [
          ...es,
          {
            id: `e_${id}`,
            source: from,
            target: id,
            sourceHandle: handle,
            animated: true,
            style: edgeStyle(handle),
          },
        ]);
      }
      setSelected(id);
      setPanel('inspector');
    },
    [model, nodes, selected, setNodes, setEdges, vertical],
  );

  const onConnect = useCallback(
    (c: Connection) =>
      setEdges((es) =>
        addEdge(
          {
            ...c,
            id: `e_${Date.now().toString(36)}`,
            animated: true,
            style: edgeStyle(c.sourceHandle),
          },
          es,
        ),
      ),
    [setEdges],
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const type = e.dataTransfer.getData('application/rayza-node');
    if (!type) return;
    addNode(type, rf.screenToFlowPosition({ x: e.clientX - 115, y: e.clientY - 30 }));
  };

  const deleteNode = (id: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setModel((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
    setSelected(null);
  };

  const flush = async () => {
    await api.put(`/workflows/${wf.id}`, { graph });
    setSaveState('saved');
  };

  const publish = useMutation({
    mutationFn: async () => {
      await flush();
      return api.post<{ version: number }>(`/workflows/${wf.id}/publish`, { note: '' });
    },
    onSuccess: (r) => {
      toast.success(t('Published version {version}', {
        version: r.version
      }), {
        description: t('New runs use this version. Running ones finish on theirs.'),
      });
      void qc.invalidateQueries({ queryKey: ['workflow', wf.id] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('Publish failed')),
  });

  const testRun = useMutation({
    mutationFn: async () => {
      await flush();
      const trigger = graph.nodes.find((n) => isTrigger(n.type));
      let payload: unknown = {};
      if (trigger?.type === 'trigger.manual') {
        try {
          payload = JSON.parse(String(trigger.params.samplePayload ?? '{}'));
        } catch {
          payload = {};
        }
      } else if (trigger?.type === 'trigger.webhook') {
        payload = {
          name: 'Layla',
          email: 'layla@muscatlogistics.om',
          company: 'Muscat Logistics',
          message: t('Enterprise rollout next month, budget: 12000'),
          budget: 12000,
          number: 'SO-2026-1042',
          status: 'Confirmed',
          total: 1840,
          body: t('Our dashboard is down since morning, urgent'),
          invoice: 'INV-2026-0418',
          amount: 940,
          currency: 'OMR',
          customer: 'Al Noor Trading',
        };
      }
      return api.post<{ runId: string }>(`/workflows/${wf.id}/run`, { payload, draft: true });
    },
    onSuccess: (r) => {
      setRunId(r.runId);
      setShowRun(true);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('Run failed to start')),
  });

  const status = useMutation({
    mutationFn: (s: 'active' | 'paused') => api.post(`/workflows/${wf.id}/status`, { status: s }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['workflow', wf.id] }),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('Failed')),
  });

  const sel = selected ? model[selected] : null;
  const trigger = graph.nodes.find((n) => isTrigger(n.type));

  return (
    <div className="flex h-[100dvh] flex-col lg:h-screen">
      {/* Toolbar */}
      <div className="relative z-10 flex flex-wrap items-center gap-2 border-b border-ink-700/50 bg-ink-950/80 px-3 py-2.5 backdrop-blur-xl sm:px-4">
        <Button size="icon" variant="ghost" onClick={() => nav('/workflows')} aria-label={t('Back')}>
          <ArrowLeft className='h-4 w-4 rtl:-scale-x-100' />
        </Button>
        <div className="min-w-0 flex-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!editable}
            className="w-full max-w-md truncate rounded-lg bg-transparent px-1 text-[15px] font-semibold text-white outline-none hover:bg-ink-800/60 focus:bg-ink-800/80"
            aria-label={t('Workflow name')}
          />
          <div className="flex items-center gap-2 px-1 text-[11px] text-ink-400">
            <StatusBadge status={wf.status} />
            <span className="whitespace-nowrap">
              {wf.publishedVersion ? t('v{publishedVersion} live', {
                publishedVersion: wf.publishedVersion
              }) : t('never published')}
            </span>
            <span className="hidden items-center gap-1 sm:flex">
              {saveState === 'saving' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : saveState === 'saved' ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
              {saveState === 'saving'
                ? t('Saving')
                : saveState === 'saved'
                  ? t('Draft saved')
                  : t('Unsaved')}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 lg:hidden">
          <Button
            size="icon"
            variant="secondary"
            onClick={() => setPanel(panel === 'palette' ? null : 'palette')}
            aria-label={t('Nodes')}
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            onClick={() => setPanel(panel === 'inspector' ? null : 'inspector')}
            aria-label={t('Inspector')}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </Button>
        </div>
        <div className="hidden md:block">
          <LangSwitch tone="dark" />
        </div>
        {wf.publishedVersion && (
          <div className="hidden items-center gap-2 rounded-xl border border-ink-600/50 bg-ink-900/60 px-3 py-1.5 md:flex">
            <span className="text-xs text-ink-300">{t('Active')}</span>
            <Toggle
              checked={wf.status === 'active'}
              onChange={(v) => status.mutate(v ? 'active' : 'paused')}
              label={t('Active')}
            />
          </div>
        )}
        <Link to={`/runs?workflowId=${wf.id}`} className="hidden md:block">
          <Button size="sm" variant="ghost" icon={<History className="h-4 w-4" />}>{t('Runs')}</Button>
        </Link>
        <Button
          size="sm"
          variant="outline"
          icon={<Play className="h-3.5 w-3.5" />}
          loading={testRun.isPending}
          onClick={() => testRun.mutate()}
          disabled={!editable || errors.length > 0}
          aria-label={t('Test run')}
        >
          <span className="hidden sm:inline">{t('Test run')}</span>
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon={
            wf.dirty || saveState !== 'saved' ? (
              <Rocket className="h-3.5 w-3.5" />
            ) : (
              <CloudUpload className="h-3.5 w-3.5" />
            )
          }
          loading={publish.isPending}
          onClick={() => publish.mutate()}
          disabled={!editable || errors.length > 0}
          aria-label={t('Publish')}
        >
          <span className="hidden sm:inline">{t('Publish')}</span>
        </Button>
      </div>

      <div className="relative flex min-h-0 flex-1">
        {/* Palette (desktop) */}
        <aside className="hidden w-60 shrink-0 border-e border-ink-700/50 bg-ink-950/60 backdrop-blur lg:block">
          <Palette onAdd={(tx) => addNode(tx)} hasTrigger={!!trigger} />
        </aside>

        {/* Canvas */}
        <div
          ref={wrapper}
          className="relative min-w-0 flex-1"
          onDrop={onDrop}
          onDragOver={(e) => e.preventDefault()}
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_40%,rgb(59_130_246/0.10),transparent)]" />
          <div
            className="absolute inset-x-0 top-0 transition-[bottom] duration-300"
            style={{ bottom: showRun && runId ? '44%' : 0 }}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={editable ? onNodesChange : undefined}
              onEdgesChange={editable ? onEdgesChange : undefined}
              onConnect={editable ? onConnect : undefined}
              onNodeClick={(_, n) => {
                setSelected(n.id);
                if (window.innerWidth < 1024) setPanel('inspector');
              }}
              onPaneClick={() => setSelected(null)}
              onNodesDelete={(ns) => ns.forEach((n) => deleteNode(n.id))}
              fitView
              fitViewOptions={{ padding: 0.18, maxZoom: 1.15 }}
              minZoom={0.2}
              proOptions={{ hideAttribution: true }}
              defaultEdgeOptions={{ type: 'default' }}
              deleteKeyCode={editable ? ['Backspace', 'Delete'] : null}
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={24}
                size={1.6}
                color="rgba(110,150,230,0.45)"
              />
              <Controls
                showInteractive={false}
                position="bottom-left"
                className="!hidden sm:!block"
              />
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                style={{ width: 160, height: 100 }}
                className="!hidden md:!block"
                nodeColor={(n) =>
                  getNodeDefinition((n.data as { type: string }).type)?.accent ?? '#3b82f6'
                }
                nodeBorderRadius={8}
                maskColor="rgba(2,4,13,0.7)"
              />
            </ReactFlow>
          </div>

          {runId && !showRun && (
            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              onClick={() => setShowRun(true)}
              className="glass absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-xs text-ink-100"
            >
              <Terminal className="h-3.5 w-3.5 text-neon-sky" /> {t('Show run log')}</motion.button>
          )}

          <AnimatePresence>
            {showRun && runId && (
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 320, damping: 34 }}
                onAnimationComplete={() =>
                  rf.fitView({ padding: 0.15, maxZoom: 1.15, duration: 400 })
                }
                className="absolute inset-x-0 bottom-0 z-10 h-[44%] min-h-[240px] border-t border-neon-blue/30 bg-ink-950/95 shadow-[0_-20px_60px_-20px_rgb(59_130_246/0.35)] backdrop-blur-xl"
              >
                <RunPanel
                  runId={runId}
                  run={run.data}
                  onClose={() => setShowRun(false)}
                  onSelect={(id) => setSelected(id)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Inspector (desktop) */}
        <aside className="hidden w-[340px] shrink-0 overflow-y-auto border-s border-ink-700/50 bg-ink-950/60 backdrop-blur lg:block">
          <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-ink-700/50 bg-ink-950/80 px-4 py-3 backdrop-blur">
            <PanelRight className="h-4 w-4 text-neon-sky" />
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-200">
              {sel ? t('Node settings') : t('Workflow')}
            </span>
            {errors.length > 0 && (
              <span className="ms-auto rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                {t('{length} to fix', {
                  length: errors.length
                })}</span>
            )}
          </div>
          {sel ? (
            <NodeInspector
              node={sel}
              issues={issues}
              onChange={(n) => setModel((m) => ({ ...m, [n.id]: n }))}
              onDelete={() => deleteNode(sel.id)}
            />
          ) : (
            <WorkflowInspector wf={wf} issues={issues} triggerType={trigger?.type} />
          )}
        </aside>

        {/* Mobile sheets */}
        <AnimatePresence>
          {panel && (
            <motion.div
              className="absolute inset-0 z-20 bg-ink-950/60 backdrop-blur-sm lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setPanel(null)}
            >
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 340, damping: 34 }}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-0 bottom-0 max-h-[78%] overflow-y-auto rounded-t-3xl border-t border-neon-blue/30 bg-gradient-to-b from-ink-850 to-ink-950"
              >
                <div className="sticky top-0 z-10 flex items-center justify-between bg-ink-850/95 px-4 pb-2 pt-3 backdrop-blur">
                  <div className="mx-auto h-1 w-10 rounded-full bg-ink-500" />
                  <button
                    className="absolute end-3 top-2 rounded-lg p-1.5 text-ink-300"
                    onClick={() => setPanel(null)}
                    aria-label={t('Close')}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {panel === 'palette' ? (
                  <Palette
                    onAdd={(tx) => {
                      addNode(tx);
                    }}
                    hasTrigger={!!trigger}
                  />
                ) : sel ? (
                  <NodeInspector
                    node={sel}
                    issues={issues}
                    onChange={(n) => setModel((m) => ({ ...m, [n.id]: n }))}
                    onDelete={() => deleteNode(sel.id)}
                  />
                ) : (
                  <WorkflowInspector wf={wf} issues={issues} triggerType={trigger?.type} />
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export default function EditorPage() {
  const { id } = useParams();
  const q = useQuery({
    queryKey: ['workflow', id],
    queryFn: () => api.get<WorkflowDetail>(`/workflows/${id}`),
  });
  if (!q.data) return <Splash inline />;
  return (
    <ReactFlowProvider>
      <Editor key={q.data.id} wf={q.data} />
    </ReactFlowProvider>
  );
}
