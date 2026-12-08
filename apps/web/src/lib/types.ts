import type { GraphIssue, RunStatus, StepStatus, WorkflowGraph } from '@rayza-flow/core';

export interface Me {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'editor' | 'viewer';
}

export interface WorkflowSummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  status: 'draft' | 'active' | 'paused';
  updatedAt: string;
  publishedVersion: number | null;
  lastStatus: RunStatus | null;
  lastRunAt: string | null;
  nextFireAt: string | null;
  runs7d: number;
  succeeded7d: number;
  failed7d: number;
  p50Ms: number;
  spark: number[];
  nodeCount: number;
  triggerType: string | null;
}

export interface WorkflowDetail {
  id: string;
  name: string;
  description: string;
  tags: string[];
  status: 'draft' | 'active' | 'paused';
  graph: WorkflowGraph;
  publishedVersion: number | null;
  dirty: boolean;
  webhookUrl: string;
  schedule: {
    cron: string;
    timezone: string;
    nextFireAt: string;
    enabled: boolean;
    upcoming: string[];
  } | null;
  issues: GraphIssue[];
  updatedAt: string;
}

export interface RunListItem {
  id: string;
  status: RunStatus;
  trigger: 'manual' | 'webhook' | 'cron' | 'replay';
  workflowId: string;
  workflowName: string;
  version: number;
  isTest: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  error: { message: string; nodeName?: string } | null;
  replayOf: string | null;
  steps: number;
  attempts: number;
}

export interface Step {
  id: number;
  nodeId: string;
  nodeName: string;
  nodeType: string;
  status: StepStatus;
  attempt: number;
  branch: string | null;
  input: unknown;
  output: unknown;
  error: { message: string; code?: string; retryable?: boolean } | null;
  nextRetryAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
}

export interface RunDetail extends Omit<RunListItem, 'steps' | 'attempts' | 'version'> {
  version: number | null;
  payload: unknown;
  graph: WorkflowGraph;
  steps: Step[];
  claims: number;
  availableAt: string;
  deadLetter: { id: string; status: string; replayRunId: string | null } | null;
}

export interface RunEvent {
  id: number;
  runId: string;
  nodeId: string | null;
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  data: unknown;
  createdAt: string;
}

export interface DeadLetter {
  id: string;
  runId: string;
  workflowId: string;
  workflowName: string;
  nodeId: string | null;
  nodeName: string | null;
  nodeType: string | null;
  error: { message: string; code?: string };
  attempts: number;
  status: 'open' | 'replayed' | 'discarded';
  replayRunId: string | null;
  replayStatus: RunStatus | null;
  trigger: string;
  payload: unknown;
  createdAt: string;
  resolvedAt: string | null;
}

export interface Dashboard {
  days: number;
  bucket: 'hour' | 'day';
  kpis: {
    runs: number;
    runsPrev: number;
    successRate: number;
    successRatePrev: number;
    failed: number;
    p50Ms: number;
    p95Ms: number;
    retries: number;
    openDeadLetters: number;
    activeWorkflows: number;
    totalWorkflows: number;
  };
  queue: { ready: number; scheduled: number; running: number };
  series: { at: string; succeeded: number; failed: number; replayed: number; p50Ms: number }[];
  byWorkflow: { id: string; name: string; runs: number; failed: number; p95: number }[];
  byNode: { type: string; executions: number; failed: number; retries: number; avgMs: number }[];
  triggers: { trigger: string; runs: number }[];
  recentFailures: {
    id: string;
    createdAt: string;
    error: { message: string; nodeName?: string };
    workflowName: string;
  }[];
  workers: {
    id: string;
    hostname: string;
    concurrency: number;
    runsProcessed: number;
    lastHeartbeatAt: string;
  }[];
}

export interface Credential {
  id: string;
  name: string;
  type: string;
  publicData: Record<string, string>;
  createdAt: string;
  lastUsedAt: string | null;
  usedBy: number;
}
