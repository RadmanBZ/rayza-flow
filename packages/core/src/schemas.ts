import { z } from 'zod';

/** Retry policy attached to a node. Delays are computed by `retryDelay`. */
export const retryPolicySchema = z.object({
  maxAttempts: z.number().int().min(1).max(20).default(3),
  backoff: z.enum(['exponential', 'fixed']).default('exponential'),
  initialDelayMs: z.number().int().min(0).max(3_600_000).default(1_000),
  maxDelayMs: z.number().int().min(0).max(86_400_000).default(60_000),
});
export type RetryPolicy = z.infer<typeof retryPolicySchema>;

export const DEFAULT_RETRY: RetryPolicy = {
  maxAttempts: 3,
  backoff: 'exponential',
  initialDelayMs: 1_000,
  maxDelayMs: 60_000,
};

const id = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'letters, digits, _ and - only');

export const workflowNodeSchema = z.object({
  id,
  type: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }),
  params: z.record(z.string(), z.unknown()).default({}),
  retry: retryPolicySchema.partial().optional(),
  timeoutMs: z.number().int().min(100).max(600_000).optional(),
  disabled: z.boolean().optional(),
});
export type WorkflowNode = z.infer<typeof workflowNodeSchema>;

export const workflowEdgeSchema = z.object({
  id,
  source: id,
  target: id,
  /** Output handle on the source node, e.g. `true` / `false` for an IF node. */
  sourceHandle: z.string().max(32).nullish(),
});
export type WorkflowEdge = z.infer<typeof workflowEdgeSchema>;

export const workflowGraphSchema = z.object({
  nodes: z.array(workflowNodeSchema).max(200),
  edges: z.array(workflowEdgeSchema).max(400),
});
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>;

export const RUN_STATUSES = [
  'queued',
  'running',
  'waiting',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const STEP_STATUSES = [
  'pending',
  'running',
  'retrying',
  'waiting',
  'succeeded',
  'failed',
  'skipped',
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const TRIGGER_KINDS = ['manual', 'webhook', 'cron', 'replay'] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export const ROLES = ['owner', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const CREDENTIAL_TYPES = [
  'http_bearer',
  'http_header',
  'rayza_crm',
  'rayza_erp',
  'smtp',
  'gemini',
] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

export const workflowCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(8).default([]),
  graph: workflowGraphSchema.optional(),
  templateId: z.string().max(64).optional(),
});

export const workflowUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  tags: z.array(z.string().trim().min(1).max(24)).max(8).optional(),
  graph: workflowGraphSchema.optional(),
});

export const credentialCreateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  type: z.enum(CREDENTIAL_TYPES),
  data: z.record(z.string(), z.string().max(4000)),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
});
