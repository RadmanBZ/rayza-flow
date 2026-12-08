import type { CredentialType } from '@rayza-flow/core';
import type { LlmProvider } from './llm.js';
import type { Mailer } from './mailer.js';

export class NodeError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
    public readonly code = 'node_error',
    public readonly data?: unknown,
  ) {
    super(message);
    this.name = 'NodeError';
  }
}

export interface ResolvedCredential {
  id: string;
  type: CredentialType;
  data: Record<string, string>;
}

export interface NodeContext {
  runId: string;
  workflowId: string;
  nodeId: string;
  nodeName: string;
  attempt: number;
  /** Stable across retries of the same step: `${runId}:${nodeId}`. */
  idempotencyKey: string;
  params: Record<string, unknown>;
  input: unknown;
  trigger: unknown;
  signal: AbortSignal;
  log(level: 'debug' | 'info' | 'warn' | 'error', message: string, data?: unknown): Promise<void>;
  credential(id: unknown, allowed: CredentialType[]): Promise<ResolvedCredential | null>;
  services: Services;
}

export interface Services {
  llm: LlmProvider;
  mailer: Mailer;
  fetch: typeof fetch;
}

export interface NodeResult {
  output: unknown;
  /** Output handle taken (branching nodes). */
  branch?: string;
  /** Park the run until this time (durable delay). */
  waitUntil?: Date;
}

export type NodeExecutor = (ctx: NodeContext) => Promise<NodeResult>;
