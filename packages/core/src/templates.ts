import type { WorkflowGraph } from './schemas.js';

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  tags: string[];
  graph: WorkflowGraph;
}

const at = (x: number, y: number) => ({ x, y });

export const TEMPLATES: WorkflowTemplate[] = [
  {
    id: 'lead-triage',
    name: 'AI lead triage to CRM',
    description:
      'Score inbound leads with Gemini, push hot leads to RAYZA CRM and email sales; nurture the rest.',
    tags: ['ai', 'crm', 'sales'],
    graph: {
      nodes: [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'Lead form',
          position: at(0, 160),
          params: { requireSignature: true },
        },
        {
          id: 'classify',
          type: 'ai.gemini',
          name: 'Classify',
          position: at(300, 160),
          params: {
            model: 'gemini-2.5-flash',
            mode: 'json',
            system:
              'You qualify B2B leads. Reply with JSON {"tier":"hot|warm|cold","reason":string}.',
            prompt:
              'Company: {{ $trigger.company }}\nMessage: {{ $trigger.message }}\nBudget: {{ $trigger.budget | default:"unknown" }}',
          },
        },
        {
          id: 'is_hot',
          type: 'logic.if',
          name: 'Hot lead?',
          position: at(600, 160),
          params: { left: '{{ $json.tier }}', operator: 'equals', right: 'hot' },
        },
        {
          id: 'crm',
          type: 'rayza.crm',
          name: 'Score in CRM',
          position: at(900, 60),
          params: { action: 'find_contact', email: '{{ $trigger.email }}' },
        },
        {
          id: 'alert',
          type: 'email.send',
          name: 'Alert sales',
          position: at(1200, 60),
          params: {
            to: 'sales@rayza.demo',
            subject: 'Hot lead: {{ $trigger.company }}',
            body: '{{ $node.Classify.reason }}\n\nContact: {{ $trigger.email }}',
          },
        },
        {
          id: 'nurture',
          type: 'email.send',
          name: 'Nurture email',
          position: at(900, 280),
          params: {
            to: '{{ $trigger.email }}',
            subject: 'Thanks for reaching out, {{ $trigger.name }}',
            body: 'We will be in touch with a few resources that fit {{ $trigger.company }}.',
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'hook', target: 'classify' },
        { id: 'e2', source: 'classify', target: 'is_hot' },
        { id: 'e3', source: 'is_hot', target: 'crm', sourceHandle: 'true' },
        { id: 'e4', source: 'crm', target: 'alert' },
        { id: 'e5', source: 'is_hot', target: 'nurture', sourceHandle: 'false' },
      ],
    },
  },
  {
    id: 'low-stock',
    name: 'Low stock alert from ERP',
    description:
      'Every weekday at 8:00 check RAYZA ERP stock and email purchasing when items fall under reorder level.',
    tags: ['erp', 'inventory'],
    graph: {
      nodes: [
        {
          id: 'cron',
          type: 'trigger.cron',
          name: 'Weekdays 08:00',
          position: at(0, 120),
          params: { cron: '0 8 * * 1-5', timezone: 'Asia/Muscat' },
        },
        {
          id: 'stock',
          type: 'rayza.erp',
          name: 'Stock levels',
          position: at(300, 120),
          params: { action: 'stock_lookup', search: '' },
        },
        {
          id: 'shape',
          type: 'data.transform',
          name: 'Summarise',
          position: at(600, 120),
          params: { fields: { count: '{{ $json.low | length }}', items: '{{ $json.low }}' } },
        },
        {
          id: 'any',
          type: 'logic.if',
          name: 'Anything low?',
          position: at(900, 120),
          params: { left: '{{ $json.count }}', operator: 'gt', right: '0' },
        },
        {
          id: 'mail',
          type: 'email.send',
          name: 'Email purchasing',
          position: at(1200, 40),
          params: {
            to: 'purchasing@rayza.demo',
            subject: '{{ $json.count }} items below reorder level',
            body: '{{ $node.Summarise.items | json }}',
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'cron', target: 'stock' },
        { id: 'e2', source: 'stock', target: 'shape' },
        { id: 'e3', source: 'shape', target: 'any' },
        { id: 'e4', source: 'any', target: 'mail', sourceHandle: 'true' },
      ],
    },
  },
  {
    id: 'receivables',
    name: 'Polite payment reminders',
    description:
      'Weekly: fetch overdue receivables from ERP, draft a courteous reminder with Gemini and send it.',
    tags: ['erp', 'ai', 'finance'],
    graph: {
      nodes: [
        {
          id: 'cron',
          type: 'trigger.cron',
          name: 'Mondays 10:00',
          position: at(0, 100),
          params: { cron: '0 10 * * 1', timezone: 'Asia/Muscat' },
        },
        {
          id: 'ar',
          type: 'rayza.erp',
          name: 'Overdue invoices',
          position: at(300, 100),
          params: { action: 'list_receivables' },
        },
        {
          id: 'draft',
          type: 'ai.gemini',
          name: 'Draft reminder',
          position: at(600, 100),
          params: {
            mode: 'text',
            prompt:
              'Write a short, polite payment reminder for these overdue balances:\n{{ $json.overdue | json }}',
          },
        },
        {
          id: 'send',
          type: 'email.send',
          name: 'Send reminder',
          position: at(900, 100),
          params: {
            to: 'accounts@rayza.demo',
            subject: 'Friendly reminder: overdue balance',
            body: '{{ $json.text }}',
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'cron', target: 'ar' },
        { id: 'e2', source: 'ar', target: 'draft' },
        { id: 'e3', source: 'draft', target: 'send' },
      ],
    },
  },
  {
    id: 'order-sync',
    name: 'ERP order status to CRM',
    description:
      'Receive order events from RAYZA ERP and keep the CRM timeline in sync, idempotently.',
    tags: ['erp', 'crm', 'integration'],
    graph: {
      nodes: [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'Order event',
          position: at(0, 100),
          params: { requireSignature: true },
        },
        {
          id: 'map',
          type: 'data.transform',
          name: 'Map order',
          position: at(300, 100),
          params: {
            fields: {
              ref: '{{ $trigger.number }}',
              status: '{{ $trigger.status | lower }}',
              total: '{{ $trigger.total }}',
              eta: '{{ $trigger.eta | default:"" }}',
            },
          },
        },
        {
          id: 'crm',
          type: 'rayza.crm',
          name: 'Push to CRM',
          position: at(600, 100),
          params: { action: 'sync_orders', orders: '[{{ $json | json }}]' },
        },
      ],
      edges: [
        { id: 'e1', source: 'hook', target: 'map' },
        { id: 'e2', source: 'map', target: 'crm' },
      ],
    },
  },
  {
    id: 'uptime',
    name: 'Uptime monitor',
    description: 'Ping an endpoint every 5 minutes and email on-call when it is down.',
    tags: ['ops'],
    graph: {
      nodes: [
        {
          id: 'cron',
          type: 'trigger.cron',
          name: 'Every 5 min',
          position: at(0, 100),
          params: { cron: '*/5 * * * *', timezone: 'UTC' },
        },
        {
          id: 'ping',
          type: 'http.request',
          name: 'Health check',
          position: at(300, 100),
          params: { method: 'GET', url: 'https://example.com/health', failOnStatus: false },
          retry: { maxAttempts: 2 },
        },
        {
          id: 'ok',
          type: 'logic.if',
          name: 'Healthy?',
          position: at(600, 100),
          params: { left: '{{ $json.status }}', operator: 'equals', right: '200' },
        },
        {
          id: 'page',
          type: 'email.send',
          name: 'Page on-call',
          position: at(900, 200),
          params: {
            to: 'oncall@rayza.demo',
            subject: 'Health check failed',
            body: 'Status {{ $node["Health check"].status }}',
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'cron', target: 'ping' },
        { id: 'e2', source: 'ping', target: 'ok' },
        { id: 'e3', source: 'ok', target: 'page', sourceHandle: 'false' },
      ],
    },
  },
  {
    id: 'ticket-summary',
    name: 'Support ticket summariser',
    description:
      'Summarise long support emails with Gemini and post the summary to a chat webhook.',
    tags: ['ai', 'support'],
    graph: {
      nodes: [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'New ticket',
          position: at(0, 100),
          params: {},
        },
        {
          id: 'sum',
          type: 'ai.gemini',
          name: 'Summarise',
          position: at(300, 100),
          params: {
            mode: 'json',
            prompt:
              'Summarise this ticket as JSON {"summary":string,"sentiment":"positive|neutral|negative","priority":"low|normal|urgent"}:\n{{ $trigger.body }}',
          },
        },
        {
          id: 'post',
          type: 'http.request',
          name: 'Post to chat',
          position: at(600, 100),
          params: {
            method: 'POST',
            url: 'https://chat.example.com/hooks/support',
            body: '{"text":"[{{ $json.priority | upper }}] {{ $json.summary }}"}',
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'hook', target: 'sum' },
        { id: 'e2', source: 'sum', target: 'post' },
      ],
    },
  },
];

export const EMPTY_GRAPH: WorkflowGraph = {
  nodes: [
    {
      id: 'trigger',
      type: 'trigger.manual',
      name: 'Manual trigger',
      position: { x: 0, y: 100 },
      params: { samplePayload: '{}' },
    },
  ],
  edges: [],
};
