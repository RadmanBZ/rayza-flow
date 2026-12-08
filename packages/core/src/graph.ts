import { getNodeDefinition, isTrigger } from './catalog.js';
import { checkTemplate } from './expression.js';
import {
  DEFAULT_RETRY,
  type RetryPolicy,
  type WorkflowGraph,
  type WorkflowNode,
} from './schemas.js';

export interface GraphIssue {
  level: 'error' | 'warning';
  message: string;
  nodeId?: string;
}

/** Static checks run on save (warnings) and on publish (errors block). */
export function validateGraph(graph: WorkflowGraph): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const ids = new Set<string>();
  for (const n of graph.nodes) {
    if (ids.has(n.id))
      issues.push({ level: 'error', message: `Duplicate node id ${n.id}`, nodeId: n.id });
    ids.add(n.id);
  }
  const names = new Set<string>();
  for (const n of graph.nodes) {
    if (names.has(n.name))
      issues.push({
        level: 'error',
        message: `Two nodes are named "${n.name}"; names must be unique for $node references`,
        nodeId: n.id,
      });
    names.add(n.name);
  }

  const triggers = graph.nodes.filter((n) => isTrigger(n.type));
  if (triggers.length === 0)
    issues.push({ level: 'error', message: 'Add a trigger (webhook, schedule or manual)' });
  if (triggers.length > 1)
    issues.push({ level: 'error', message: 'A workflow has exactly one trigger' });

  for (const e of graph.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) {
      issues.push({ level: 'error', message: `Edge ${e.id} points to a missing node` });
      continue;
    }
    if (e.source === e.target)
      issues.push({ level: 'error', message: 'A node cannot connect to itself', nodeId: e.source });
    const target = graph.nodes.find((n) => n.id === e.target);
    if (target && isTrigger(target.type))
      issues.push({ level: 'error', message: 'Triggers cannot have inputs', nodeId: target.id });
    const source = graph.nodes.find((n) => n.id === e.source);
    const def = source && getNodeDefinition(source.type);
    const handle = e.sourceHandle ?? 'main';
    if (def && !def.outputs.includes(handle)) {
      issues.push({
        level: 'error',
        message: `${source.name} has no "${handle}" output`,
        nodeId: source.id,
      });
    }
  }

  if (hasCycle(graph))
    issues.push({ level: 'error', message: 'The workflow contains a loop; flows must be acyclic' });

  const reachable = reachableFrom(graph, triggers[0]?.id);
  for (const n of graph.nodes) {
    const def = getNodeDefinition(n.type);
    if (!def) {
      issues.push({ level: 'error', message: `Unknown node type ${n.type}`, nodeId: n.id });
      continue;
    }
    if (!isTrigger(n.type) && !reachable.has(n.id)) {
      issues.push({
        level: 'warning',
        message: `${n.name} is not connected to the trigger and will never run`,
        nodeId: n.id,
      });
    }
    for (const f of def.fields) {
      if (
        f.showIf &&
        !f.showIf.equals.includes(
          String(n.params[f.showIf.key] ?? fieldDefault(def.fields, f.showIf.key)),
        )
      )
        continue;
      const v = n.params[f.key];
      if (f.required && (v === undefined || v === null || v === '')) {
        issues.push({ level: 'error', message: `${n.name}: ${f.label} is required`, nodeId: n.id });
      }
      if (typeof v === 'string' && f.expression) {
        const err = checkTemplate(v);
        if (err)
          issues.push({ level: 'error', message: `${n.name}: ${f.label}: ${err}`, nodeId: n.id });
      }
      if (f.kind === 'cron' && typeof v === 'string' && v.trim().split(/\s+/).length !== 5) {
        issues.push({
          level: 'error',
          message: `${n.name}: cron needs 5 fields (min hour day month weekday)`,
          nodeId: n.id,
        });
      }
    }
  }
  return issues;
}

function fieldDefault(fields: { key: string; default?: unknown }[], key: string): unknown {
  return fields.find((f) => f.key === key)?.default;
}

function hasCycle(graph: WorkflowGraph): boolean {
  return topoOrder(graph) === null;
}

/** Kahn's algorithm; returns null when there is a cycle. Ties keep declaration order. */
export function topoOrder(graph: WorkflowGraph): string[] | null {
  const indeg = new Map(graph.nodes.map((n) => [n.id, 0]));
  for (const e of graph.edges)
    if (indeg.has(e.target)) indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  const queue = graph.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const out: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    out.push(id);
    for (const e of graph.edges) {
      if (e.source !== id || !indeg.has(e.target)) continue;
      const d = (indeg.get(e.target) ?? 0) - 1;
      indeg.set(e.target, d);
      if (d === 0) queue.push(e.target);
    }
  }
  return out.length === graph.nodes.length ? out : null;
}

function reachableFrom(graph: WorkflowGraph, start: string | undefined): Set<string> {
  const seen = new Set<string>();
  if (!start) return seen;
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of graph.edges) if (e.source === id) stack.push(e.target);
  }
  return seen;
}

export interface NodeState {
  status: 'pending' | 'running' | 'retrying' | 'waiting' | 'succeeded' | 'failed' | 'skipped';
  /** Output handle taken by a branching node (e.g. `true`). */
  branch?: string | null;
}

export interface Plan {
  /** Nodes whose inputs are all resolved and at least one input is active. */
  ready: string[];
  /** Nodes that can never run because every input is inactive. */
  skip: string[];
  /** Nothing left to do. */
  complete: boolean;
}

/**
 * Decide what the engine does next from the persisted step states. This is a
 * pure function of the graph and the checkpoint, which is what makes a run
 * resumable after a crash: the worker that picks the run up re-derives the
 * same plan.
 */
export function planNext(
  graph: WorkflowGraph,
  states: Record<string, NodeState | undefined>,
): Plan {
  const ready: string[] = [];
  const skip: string[] = [];
  const order = topoOrder(graph) ?? graph.nodes.map((n) => n.id);
  // Work on a copy so that skips cascade within one planning pass.
  const view: Record<string, NodeState | undefined> = { ...states };
  for (const id of order) {
    const node = graph.nodes.find((n) => n.id === id)!;
    if (view[id] && view[id]!.status !== 'pending') continue;
    if (isTrigger(node.type)) {
      ready.push(id);
      continue;
    }
    const incoming = graph.edges.filter((e) => e.target === id);
    if (incoming.length === 0) {
      view[id] = { status: 'skipped' };
      skip.push(id);
      continue;
    }
    let unresolved = false;
    let active = false;
    for (const e of incoming) {
      const s = view[e.source];
      if (!s || ['pending', 'running', 'retrying', 'waiting'].includes(s.status)) {
        unresolved = true;
        break;
      }
      if (s.status === 'succeeded') {
        const handle = e.sourceHandle ?? 'main';
        if (!s.branch || s.branch === handle) active = true;
      }
    }
    if (unresolved) continue;
    if (active) ready.push(id);
    else {
      view[id] = { status: 'skipped' };
      skip.push(id);
    }
  }
  const complete =
    ready.length === 0 &&
    graph.nodes.every((n) => {
      const s = view[n.id];
      return s && ['succeeded', 'skipped', 'failed'].includes(s.status);
    });
  return { ready, skip, complete };
}

/** The node whose output becomes `$json` for `nodeId`: the first active parent. */
export function primaryParent(
  graph: WorkflowGraph,
  nodeId: string,
  states: Record<string, NodeState | undefined>,
): string | undefined {
  for (const e of graph.edges) {
    if (e.target !== nodeId) continue;
    const s = states[e.source];
    if (s?.status === 'succeeded' && (!s.branch || s.branch === (e.sourceHandle ?? 'main')))
      return e.source;
  }
  return undefined;
}

export function effectiveRetry(node: WorkflowNode): RetryPolicy {
  const def = getNodeDefinition(node.type);
  const base: RetryPolicy = def?.retryable ? DEFAULT_RETRY : { ...DEFAULT_RETRY, maxAttempts: 1 };
  return { ...base, ...(node.retry ?? {}) };
}

/**
 * Delay before attempt `attempt + 1` after `attempt` failures (1-based).
 * Exponential backoff with "full jitter" on the upper half, capped.
 */
export function retryDelay(
  policy: RetryPolicy,
  attempt: number,
  random: () => number = Math.random,
): number {
  const base =
    policy.backoff === 'fixed'
      ? policy.initialDelayMs
      : Math.min(policy.maxDelayMs, policy.initialDelayMs * 2 ** Math.max(0, attempt - 1));
  const capped = Math.min(base, policy.maxDelayMs);
  return Math.round(capped / 2 + random() * (capped / 2));
}

export function triggerNode(graph: WorkflowGraph): WorkflowNode | undefined {
  return graph.nodes.find((n) => isTrigger(n.type));
}
