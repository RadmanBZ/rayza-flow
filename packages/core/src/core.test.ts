import { describe, expect, it } from 'vitest';
import {
  checkTemplate,
  ExpressionError,
  planNext,
  renderTemplate,
  renderValue,
  retryDelay,
  TEMPLATES,
  topoOrder,
  validateGraph,
  type ExpressionContext,
  type WorkflowGraph,
} from './index.js';

const ctx: ExpressionContext = {
  $json: { tier: 'hot', items: [{ sku: 'A-1' }, { sku: 'B-2' }], n: 3.14159 },
  $trigger: { email: 'Lead@Example.com', company: 'Acme' },
  $node: { Classify: { reason: 'budget fits' }, 'Health check': { status: 503 } },
  $run: { id: 'run_1', attempt: 1, workflowId: 'wf_1' },
  $now: '2026-12-08T00:00:00.000Z',
};

describe('expressions', () => {
  it('returns raw values for a whole-string expression', () => {
    expect(renderTemplate('{{ $json.items }}', ctx)).toEqual([{ sku: 'A-1' }, { sku: 'B-2' }]);
    expect(renderTemplate('{{ $json.items[1].sku }}', ctx)).toBe('B-2');
  });

  it('interpolates text and applies filters', () => {
    expect(
      renderTemplate('Hi {{ $trigger.company | upper }} ({{ $trigger.email | lower }})', ctx),
    ).toBe('Hi ACME (lead@example.com)');
    expect(renderTemplate('{{ $json.n | round:2 }}', ctx)).toBe(3.14);
    expect(renderTemplate('{{ $json.missing | default:"n/a" }}', ctx)).toBe('n/a');
    expect(renderTemplate('{{ $json.items | length }}', ctx)).toBe(2);
    expect(renderTemplate('{{ $node["Health check"].status }}', ctx)).toBe(503);
  });

  it('handles pipes inside quoted filter arguments', () => {
    expect(renderTemplate('{{ $json.missing | default:"a|b" }}', ctx)).toBe('a|b');
  });

  it('deep renders params', () => {
    expect(renderValue({ to: '{{ $trigger.email }}', list: ['{{ $json.tier }}', 2] }, ctx)).toEqual(
      {
        to: 'Lead@Example.com',
        list: ['hot', 2],
      },
    );
  });

  it('blocks prototype access and code', () => {
    expect(() => renderTemplate('{{ $json.__proto__ }}', ctx)).toThrow(ExpressionError);
    expect(() => renderTemplate('{{ $json.constructor }}', ctx)).toThrow(ExpressionError);
    expect(() => renderTemplate('{{ process.exit() }}', ctx)).toThrow(ExpressionError);
    expect(() => renderTemplate('{{ $json.tier.toString() }}', ctx)).toThrow(ExpressionError);
    expect(renderTemplate('{{ $json.toString }}', ctx)).toBeUndefined();
  });

  it('validates syntax statically', () => {
    expect(checkTemplate('ok {{ $json.a | upper }}')).toBeNull();
    expect(checkTemplate('{{ $json.a | nope }}')).toMatch(/Unknown filter/);
    expect(checkTemplate('{{ json.a }}')).toMatch(/must start/);
  });
});

const branchy: WorkflowGraph = {
  nodes: [
    { id: 't', type: 'trigger.manual', name: 'T', position: { x: 0, y: 0 }, params: {} },
    {
      id: 'if',
      type: 'logic.if',
      name: 'If',
      position: { x: 0, y: 0 },
      params: { left: 'a', operator: 'exists' },
    },
    { id: 'a', type: 'data.transform', name: 'A', position: { x: 0, y: 0 }, params: {} },
    { id: 'b', type: 'data.transform', name: 'B', position: { x: 0, y: 0 }, params: {} },
    { id: 'after_b', type: 'data.transform', name: 'AfterB', position: { x: 0, y: 0 }, params: {} },
    { id: 'join', type: 'data.transform', name: 'Join', position: { x: 0, y: 0 }, params: {} },
  ],
  edges: [
    { id: '1', source: 't', target: 'if' },
    { id: '2', source: 'if', target: 'a', sourceHandle: 'true' },
    { id: '3', source: 'if', target: 'b', sourceHandle: 'false' },
    { id: '4', source: 'b', target: 'after_b' },
    { id: '5', source: 'a', target: 'join' },
    { id: '6', source: 'after_b', target: 'join' },
  ],
};

describe('planner', () => {
  it('starts with the trigger', () => {
    expect(planNext(branchy, {})).toEqual({ ready: ['t'], skip: [], complete: false });
  });

  it('follows the taken branch and cascades skips through the other', () => {
    const plan = planNext(branchy, {
      t: { status: 'succeeded' },
      if: { status: 'succeeded', branch: 'true' },
    });
    expect(plan.ready).toEqual(['a']);
    expect(plan.skip).toEqual(['b', 'after_b']);
  });

  it('runs a join once any input is active and the rest are resolved', () => {
    const plan = planNext(branchy, {
      t: { status: 'succeeded' },
      if: { status: 'succeeded', branch: 'true' },
      a: { status: 'succeeded' },
      b: { status: 'skipped' },
      after_b: { status: 'skipped' },
    });
    expect(plan.ready).toEqual(['join']);
  });

  it('is complete when every node is terminal', () => {
    const states = Object.fromEntries(
      branchy.nodes.map((n) => [n.id, { status: 'succeeded' as const }]),
    );
    expect(planNext(branchy, states).complete).toBe(true);
  });

  it('waits on a retrying node', () => {
    const plan = planNext(branchy, { t: { status: 'succeeded' }, if: { status: 'retrying' } });
    expect(plan.ready).toEqual([]);
    expect(plan.complete).toBe(false);
  });
});

describe('graph validation', () => {
  it('accepts every bundled template (connections are picked by the user)', () => {
    for (const t of TEMPLATES) {
      const errors = validateGraph(t.graph).filter(
        (i) => i.level === 'error' && !i.message.endsWith('Connection is required'),
      );
      expect(errors, t.id).toEqual([]);
    }
  });

  it('rejects cycles, missing triggers and bad handles', () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: 'a', type: 'data.transform', name: 'A', position: { x: 0, y: 0 }, params: {} },
        { id: 'b', type: 'data.transform', name: 'B', position: { x: 0, y: 0 }, params: {} },
      ],
      edges: [
        { id: '1', source: 'a', target: 'b', sourceHandle: 'true' },
        { id: '2', source: 'b', target: 'a' },
      ],
    };
    const msgs = validateGraph(g).map((i) => i.message);
    expect(msgs).toContain('Add a trigger (webhook, schedule or manual)');
    expect(msgs).toContain('The workflow contains a loop; flows must be acyclic');
    expect(msgs.some((m) => m.includes('has no "true" output'))).toBe(true);
    expect(topoOrder(g)).toBeNull();
  });

  it('flags required fields and bad cron', () => {
    const g: WorkflowGraph = {
      nodes: [
        {
          id: 'c',
          type: 'trigger.cron',
          name: 'Cron',
          position: { x: 0, y: 0 },
          params: { cron: '* *' },
        },
        {
          id: 'h',
          type: 'http.request',
          name: 'Call',
          position: { x: 0, y: 0 },
          params: { url: '' },
        },
      ],
      edges: [{ id: '1', source: 'c', target: 'h' }],
    };
    const msgs = validateGraph(g).map((i) => i.message);
    expect(msgs).toContain('Cron: cron needs 5 fields (min hour day month weekday)');
    expect(msgs).toContain('Call: URL is required');
  });
});

describe('retry backoff', () => {
  const policy = {
    maxAttempts: 5,
    backoff: 'exponential' as const,
    initialDelayMs: 1000,
    maxDelayMs: 10_000,
  };
  it('grows exponentially with jitter in [cap/2, cap] and is capped', () => {
    expect(retryDelay(policy, 1, () => 0)).toBe(500);
    expect(retryDelay(policy, 1, () => 1)).toBe(1000);
    expect(retryDelay(policy, 3, () => 1)).toBe(4000);
    expect(retryDelay(policy, 10, () => 1)).toBe(10_000);
  });
  it('supports fixed delays', () => {
    expect(retryDelay({ ...policy, backoff: 'fixed' }, 4, () => 1)).toBe(1000);
  });
});
