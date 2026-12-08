import type { CredentialType } from './schemas.js';

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'json'
  | 'cron'
  | 'credential'
  | 'keyvalue'
  | 'boolean';

export interface NodeField {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  placeholder?: string;
  help?: string;
  options?: { value: string; label: string }[];
  default?: unknown;
  /** Credential types accepted by a `credential` field. */
  credentialTypes?: CredentialType[];
  /** Whether `{{ }}` expressions are allowed (rendered before execution). */
  expression?: boolean;
  /** Only show when another param equals one of these values. */
  showIf?: { key: string; equals: string[] };
}

export type NodeCategory = 'trigger' | 'action' | 'ai' | 'logic' | 'rayza';

export interface NodeDefinition {
  type: string;
  label: string;
  category: NodeCategory;
  description: string;
  /** lucide icon name, resolved in the web app. */
  icon: string;
  /** Accent used for the node chrome in the editor. */
  accent: string;
  outputs: string[];
  fields: NodeField[];
  /** Whether a failure is worth retrying by default. */
  retryable: boolean;
}

const crmActions = [
  { value: 'find_contact', label: 'Find contact by email' },
  { value: 'update_contact', label: 'Update contact fields' },
  { value: 'score_contact', label: 'Re-score lead with AI' },
  { value: 'move_deal', label: 'Move deal to stage' },
  { value: 'sync_orders', label: 'Push order status (ERP → CRM)' },
];

const erpActions = [
  { value: 'stock_lookup', label: 'Look up stock levels' },
  { value: 'create_customer', label: 'Create customer' },
  { value: 'create_quotation', label: 'Create quotation' },
  { value: 'list_receivables', label: 'List overdue receivables' },
];

export const NODE_CATALOG: NodeDefinition[] = [
  {
    type: 'trigger.webhook',
    label: 'Webhook',
    category: 'trigger',
    description:
      'Start a run when an HTTP request hits a unique URL. Supports HMAC signatures and Idempotency-Key.',
    icon: 'Webhook',
    accent: '#38bdf8',
    outputs: ['main'],
    retryable: false,
    fields: [
      {
        key: 'requireSignature',
        label: 'Require HMAC signature',
        kind: 'boolean',
        default: false,
        help: 'Reject requests without a valid X-Rayza-Signature header.',
      },
    ],
  },
  {
    type: 'trigger.cron',
    label: 'Schedule',
    category: 'trigger',
    description: 'Run on a cron schedule. Exactly one run per tick, even with many workers.',
    icon: 'Clock',
    accent: '#a78bfa',
    outputs: ['main'],
    retryable: false,
    fields: [
      {
        key: 'cron',
        label: 'Cron expression',
        kind: 'cron',
        required: true,
        default: '0 9 * * 1-5',
        placeholder: '*/15 * * * *',
      },
      {
        key: 'timezone',
        label: 'Time zone',
        kind: 'text',
        default: 'Asia/Muscat',
        placeholder: 'Asia/Muscat',
      },
    ],
  },
  {
    type: 'trigger.manual',
    label: 'Manual',
    category: 'trigger',
    description: 'Run on demand from the editor or the API with a JSON payload.',
    icon: 'MousePointerClick',
    accent: '#60a5fa',
    outputs: ['main'],
    retryable: false,
    fields: [{ key: 'samplePayload', label: 'Sample payload', kind: 'json', default: '{}' }],
  },
  {
    type: 'http.request',
    label: 'HTTP Request',
    category: 'action',
    description: 'Call any HTTP API. 5xx, 429 and network errors are retried; 4xx fails fast.',
    icon: 'Globe',
    accent: '#22d3ee',
    outputs: ['main'],
    retryable: true,
    fields: [
      {
        key: 'method',
        label: 'Method',
        kind: 'select',
        default: 'GET',
        options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({ value: m, label: m })),
      },
      {
        key: 'url',
        label: 'URL',
        kind: 'text',
        required: true,
        expression: true,
        placeholder: 'https://api.example.com/items/{{ $json.id }}',
      },
      {
        key: 'credential',
        label: 'Credential',
        kind: 'credential',
        credentialTypes: ['http_bearer', 'http_header'],
      },
      { key: 'headers', label: 'Headers', kind: 'keyvalue', expression: true, default: {} },
      {
        key: 'body',
        label: 'JSON body',
        kind: 'json',
        expression: true,
        showIf: { key: 'method', equals: ['POST', 'PUT', 'PATCH'] },
      },
      {
        key: 'failOnStatus',
        label: 'Fail on 4xx/5xx',
        kind: 'boolean',
        default: true,
        help: 'Turn off to branch on the status code instead.',
      },
    ],
  },
  {
    type: 'ai.gemini',
    label: 'Gemini',
    category: 'ai',
    description:
      'Generate, classify or extract with Google Gemini. JSON mode returns structured output.',
    icon: 'Sparkles',
    accent: '#c084fc',
    outputs: ['main'],
    retryable: true,
    fields: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        default: 'gemini-2.5-flash',
        options: [
          { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
          { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
        ],
      },
      {
        key: 'system',
        label: 'System instruction',
        kind: 'textarea',
        expression: true,
        placeholder: 'You are a support triage assistant…',
      },
      { key: 'prompt', label: 'Prompt', kind: 'textarea', required: true, expression: true },
      {
        key: 'mode',
        label: 'Output',
        kind: 'select',
        default: 'text',
        options: [
          { value: 'text', label: 'Text' },
          { value: 'json', label: 'JSON' },
        ],
      },
      {
        key: 'credential',
        label: 'API key',
        kind: 'credential',
        credentialTypes: ['gemini'],
        help: 'Falls back to the server key.',
      },
    ],
  },
  {
    type: 'email.send',
    label: 'Send Email',
    category: 'action',
    description:
      'Send an email through SMTP, or to the built-in outbox in development. Deduplicated per step.',
    icon: 'Mail',
    accent: '#f472b6',
    outputs: ['main'],
    retryable: true,
    fields: [
      {
        key: 'to',
        label: 'To',
        kind: 'text',
        required: true,
        expression: true,
        placeholder: '{{ $trigger.email }}',
      },
      { key: 'subject', label: 'Subject', kind: 'text', required: true, expression: true },
      { key: 'body', label: 'Body', kind: 'textarea', required: true, expression: true },
      { key: 'credential', label: 'SMTP', kind: 'credential', credentialTypes: ['smtp'] },
    ],
  },
  {
    type: 'logic.if',
    label: 'IF',
    category: 'logic',
    description: 'Route items down the true or false branch.',
    icon: 'GitBranch',
    accent: '#fbbf24',
    outputs: ['true', 'false'],
    retryable: false,
    fields: [
      {
        key: 'left',
        label: 'Value',
        kind: 'text',
        required: true,
        expression: true,
        placeholder: '{{ $json.priority }}',
      },
      {
        key: 'operator',
        label: 'Operator',
        kind: 'select',
        default: 'equals',
        options: [
          { value: 'equals', label: 'equals' },
          { value: 'not_equals', label: 'does not equal' },
          { value: 'contains', label: 'contains' },
          { value: 'gt', label: 'greater than' },
          { value: 'lt', label: 'less than' },
          { value: 'exists', label: 'is not empty' },
          { value: 'matches', label: 'matches regex' },
        ],
      },
      {
        key: 'right',
        label: 'Compare to',
        kind: 'text',
        expression: true,
        showIf: {
          key: 'operator',
          equals: ['equals', 'not_equals', 'contains', 'gt', 'lt', 'matches'],
        },
      },
    ],
  },
  {
    type: 'data.transform',
    label: 'Transform',
    category: 'logic',
    description: 'Build a new object from expressions. Values that are pure JSON are parsed.',
    icon: 'Shuffle',
    accent: '#34d399',
    outputs: ['main'],
    retryable: false,
    fields: [{ key: 'fields', label: 'Fields', kind: 'keyvalue', expression: true, default: {} }],
  },
  {
    type: 'flow.delay',
    label: 'Delay',
    category: 'logic',
    description:
      'Durable wait. The run is parked in the database, not in memory, so restarts are safe.',
    icon: 'Hourglass',
    accent: '#94a3b8',
    outputs: ['main'],
    retryable: false,
    fields: [
      { key: 'amount', label: 'Amount', kind: 'number', default: 5, required: true },
      {
        key: 'unit',
        label: 'Unit',
        kind: 'select',
        default: 'seconds',
        options: [
          { value: 'seconds', label: 'seconds' },
          { value: 'minutes', label: 'minutes' },
          { value: 'hours', label: 'hours' },
        ],
      },
    ],
  },
  {
    type: 'rayza.crm',
    label: 'RAYZA CRM',
    category: 'rayza',
    description: 'Contacts, lead scoring, deals and order sync on RAYZA CRM.',
    icon: 'Users',
    accent: '#3b82f6',
    outputs: ['main'],
    retryable: true,
    fields: [
      {
        key: 'credential',
        label: 'Connection',
        kind: 'credential',
        required: true,
        credentialTypes: ['rayza_crm'],
      },
      {
        key: 'action',
        label: 'Action',
        kind: 'select',
        default: 'find_contact',
        options: crmActions,
      },
      {
        key: 'email',
        label: 'Email',
        kind: 'text',
        expression: true,
        showIf: { key: 'action', equals: ['find_contact'] },
      },
      {
        key: 'contactId',
        label: 'Contact id',
        kind: 'text',
        expression: true,
        showIf: { key: 'action', equals: ['update_contact', 'score_contact'] },
      },
      {
        key: 'fields',
        label: 'Fields',
        kind: 'keyvalue',
        expression: true,
        showIf: { key: 'action', equals: ['update_contact'] },
      },
      {
        key: 'dealId',
        label: 'Deal id',
        kind: 'text',
        expression: true,
        showIf: { key: 'action', equals: ['move_deal'] },
      },
      {
        key: 'stage',
        label: 'Stage',
        kind: 'text',
        expression: true,
        showIf: { key: 'action', equals: ['move_deal'] },
      },
      {
        key: 'orders',
        label: 'Orders JSON',
        kind: 'json',
        expression: true,
        showIf: { key: 'action', equals: ['sync_orders'] },
      },
    ],
  },
  {
    type: 'rayza.erp',
    label: 'RAYZA ERP',
    category: 'rayza',
    description: 'Stock, customers, quotations and receivables on RAYZA ERP.',
    icon: 'Boxes',
    accent: '#6366f1',
    outputs: ['main'],
    retryable: true,
    fields: [
      {
        key: 'credential',
        label: 'Connection',
        kind: 'credential',
        required: true,
        credentialTypes: ['rayza_erp'],
      },
      {
        key: 'action',
        label: 'Action',
        kind: 'select',
        default: 'stock_lookup',
        options: erpActions,
      },
      {
        key: 'search',
        label: 'SKU or name',
        kind: 'text',
        expression: true,
        showIf: { key: 'action', equals: ['stock_lookup'] },
      },
      {
        key: 'customer',
        label: 'Customer JSON',
        kind: 'json',
        expression: true,
        showIf: { key: 'action', equals: ['create_customer'] },
      },
      {
        key: 'quotation',
        label: 'Quotation JSON',
        kind: 'json',
        expression: true,
        showIf: { key: 'action', equals: ['create_quotation'] },
      },
    ],
  },
];

export const NODE_TYPES = new Map(NODE_CATALOG.map((n) => [n.type, n]));

export function isTrigger(type: string): boolean {
  return type.startsWith('trigger.');
}

export function getNodeDefinition(type: string): NodeDefinition | undefined {
  return NODE_TYPES.get(type);
}
