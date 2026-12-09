import {
  effectiveRetry,
  getNodeDefinition,
  type GraphIssue,
  type NodeField,
  type WorkflowNode,
} from '@rayza-flow/core';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarClock,
  Copy,
  Info,
  KeyRound,
  Plus,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Field, Icon, Input, Select, Textarea, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dateTime } from '@/lib/format';
import type { Credential, WorkflowDetail } from '@/lib/types';
import { t, tr } from '@/lib/i18n';

function KeyValue({
  value,
  onChange,
}: {
  value: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const rows = Object.entries(value ?? {});
  const set = (i: number, k: string, v: string) => {
    const next = [...rows];
    next[i] = [k, v];
    onChange(Object.fromEntries(next));
  };
  return (
    <div className="space-y-1.5">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex gap-1.5">
          <Input
            className="h-9 w-[38%] font-mono text-xs"
            value={k}
            onChange={(e) => set(i, e.target.value, v)}
            placeholder={t('key')}
          />
          <Input
            className="h-9 flex-1 font-mono text-xs"
            value={v}
            onChange={(e) => set(i, k, e.target.value)}
            placeholder={t('{{ $json.value }}')}
          />
          <button
            className="rounded-lg px-2 text-ink-400 hover:bg-ink-700 hover:text-rose-300"
            onClick={() => onChange(Object.fromEntries(rows.filter((_, j) => j !== i)))}
            aria-label={t('Remove')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button
        className="flex items-center gap-1 text-xs text-neon-sky hover:underline"
        onClick={() => onChange({ ...value, [`field${rows.length + 1}`]: '' })}
      >
        <Plus className="h-3 w-3" /> {t('Add field')}</button>
    </div>
  );
}

function FieldInput({
  f,
  value,
  onChange,
  creds,
}: {
  f: NodeField;
  value: unknown;
  onChange: (v: unknown) => void;
  creds: Credential[];
}) {
  const v = value ?? f.default ?? '';
  switch (f.kind) {
    case 'select':
      return (
        <Select value={String(v)} onChange={(e) => onChange(e.target.value)}>
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {tr(o.label)}
            </option>
          ))}
        </Select>
      );
    case 'textarea':
      return (
        <Textarea
          rows={5}
          value={String(v)}
          onChange={(e) => onChange(e.target.value)}
          placeholder={tr(f.placeholder)}
        />
      );
    case 'json':
      return (
        <Textarea
          rows={5}
          value={typeof v === 'string' ? v : JSON.stringify(v, null, 2)}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t('{"key": "{{ $json.value }}"}')}
        />
      );
    case 'number':
      return (
        <Input type="number" value={String(v)} onChange={(e) => onChange(Number(e.target.value))} />
      );
    case 'boolean':
      return (
        <div className="flex items-center justify-between rounded-xl border border-ink-600/50 bg-ink-900/50 px-3 py-2">
          <span className="text-xs text-ink-300">{tr(f.help)}</span>
          <Toggle checked={Boolean(v)} onChange={onChange} label={tr(f.label)} />
        </div>
      );
    case 'keyvalue':
      return <KeyValue value={(v || {}) as Record<string, string>} onChange={onChange} />;
    case 'credential': {
      const options = creds.filter((c) => f.credentialTypes?.includes(c.type as never));
      return (
        <Select value={String(v)} onChange={(e) => onChange(e.target.value)}>
          <option value="">{f.required ? t('Choose a connection…') : t('None')}</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      );
    }
    default:
      return (
        <Input
          className={f.expression ? 'font-mono text-xs' : ''}
          value={String(v)}
          onChange={(e) => onChange(e.target.value)}
          placeholder={tr(f.placeholder)}
        />
      );
  }
}

export function NodeInspector({
  node,
  issues,
  onChange,
  onDelete,
}: {
  node: WorkflowNode;
  issues: GraphIssue[];
  onChange: (n: WorkflowNode) => void;
  onDelete: () => void;
}) {
  const def = getNodeDefinition(node.type);
  const creds =
    useQuery({ queryKey: ['credentials'], queryFn: () => api.get<Credential[]>('/credentials') })
      .data ?? [];
  const retry = effectiveRetry(node);
  if (!def) return null;
  const setParam = (k: string, v: unknown) =>
    onChange({ ...node, params: { ...node.params, [k]: v } });
  const visible = def.fields.filter(
    (f) =>
      !f.showIf ||
      f.showIf.equals.includes(
        String(
          node.params[f.showIf.key] ?? def.fields.find((x) => x.key === f.showIf!.key)?.default,
        ),
      ),
  );
  const mine = issues.filter((i) => i.nodeId === node.id);

  return (
    <div className="space-y-5 p-4">
      <div className="flex items-start gap-3">
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl"
          style={{
            background: `${def.accent}22`,
            color: def.accent,
            boxShadow: `inset 0 0 0 1px ${def.accent}55, 0 0 20px -6px ${def.accent}`,
          }}
        >
          <Icon name={def.icon} className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <Input
            className="h-9 font-semibold"
            value={node.name}
            onChange={(e) => onChange({ ...node, name: e.target.value })}
            aria-label={t('Node name')}
          />
          <p className="mt-1.5 text-[11px] leading-snug text-ink-400">{tr(def.description)}</p>
        </div>
      </div>

      {mine.length > 0 && (
        <div className="space-y-1.5">
          {mine.map((i, k) => (
            <div
              key={k}
              className={cn(
                'flex gap-2 rounded-lg px-3 py-2 text-xs ring-1',
                i.level === 'error'
                  ? 'bg-rose-500/10 text-rose-200 ring-rose-500/30'
                  : 'bg-amber-400/10 text-amber-200 ring-amber-400/30',
              )}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {tr(i.message)}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-4">
        {visible.map((f) => (
          <Field
            key={f.key}
            label={`${tr(f.label)}${f.required ? ' *' : ''}`}
            help={f.kind !== 'boolean' ? tr(f.help) : undefined}
          >
            <FieldInput
              f={f}
              value={node.params[f.key]}
              onChange={(v) => setParam(f.key, v)}
              creds={creds}
            />
          </Field>
        ))}
      </div>

      {def.fields.some((f) => f.expression) && (
        <div className="rounded-xl border border-neon-blue/20 bg-neon-blue/5 p-3 text-[11px] leading-relaxed text-ink-300">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-neon-sky">
            <Info className="h-3.5 w-3.5" /> {t('Expressions')}</div>
          <code className="font-mono text-ink-100">{'{{ $json.field }}'}</code> {t('previous step ·')} 
          <code className="font-mono text-ink-100">{'{{ $trigger.x }}'}</code> {t('trigger payload ·')} 
          <code className="font-mono text-ink-100">{'{{ $node.Name.x }}'}</code> {t('any step. Filters: upper, lower, default, json, length, round.')}</div>
      )}

      {def.category !== 'trigger' && (
        <div className="space-y-3 rounded-xl border border-ink-700/60 bg-ink-900/40 p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-300">{t('Reliability')}</div>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('Max attempts')}>
              <Input
                type="number"
                min={1}
                max={20}
                value={retry.maxAttempts}
                onChange={(e) =>
                  onChange({
                    ...node,
                    retry: { ...node.retry, maxAttempts: Number(e.target.value) },
                  })
                }
              />
            </Field>
            <Field label={t('Backoff')}>
              <Select
                value={retry.backoff}
                onChange={(e) =>
                  onChange({
                    ...node,
                    retry: { ...node.retry, backoff: e.target.value as 'exponential' },
                  })
                }
              >
                <option value="exponential">{t('Exponential')}</option>
                <option value="fixed">{t('Fixed')}</option>
              </Select>
            </Field>
            <Field label={t('First delay (ms)')}>
              <Input
                type="number"
                value={retry.initialDelayMs}
                onChange={(e) =>
                  onChange({
                    ...node,
                    retry: { ...node.retry, initialDelayMs: Number(e.target.value) },
                  })
                }
              />
            </Field>
            <Field label={t('Timeout (ms)')}>
              <Input
                type="number"
                value={node.timeoutMs ?? 60000}
                onChange={(e) => onChange({ ...node, timeoutMs: Number(e.target.value) })}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-ink-300">{t('Disable (pass input through)')}</span>
            <Toggle
              checked={!!node.disabled}
              onChange={(v) => onChange({ ...node, disabled: v })}
              label={t('Disable node')}
            />
          </div>
        </div>
      )}

      <Button
        variant="danger"
        size="sm"
        className="w-full"
        icon={<Trash2 className="h-3.5 w-3.5" />}
        onClick={onDelete}
      >{t('Delete node')}</Button>
    </div>
  );
}

export function WorkflowInspector({
  wf,
  issues,
  triggerType,
}: {
  wf: WorkflowDetail;
  issues: GraphIssue[];
  triggerType?: string;
}) {
  const [secret, setSecret] = useState<string | null>(null);
  const copy = (tx: string) => {
    void navigator.clipboard.writeText(tx);
    toast.success(t('Copied'));
  };
  const reveal = async () =>
    setSecret((await api.get<{ secret: string }>(`/workflows/${wf.id}/webhook`)).secret);
  const curl = `curl -X POST ${wf.webhookUrl} \\\n  -H 'content-type: application/json' \\\n  -H 'idempotency-key: order-1042' \\\n  -d '{"email":"lead@acme.com"}'`;
  return (
    <div className="space-y-5 p-4">
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{t('Workflow')}</div>
        <p className="text-sm text-ink-200">{wf.description || t('No description.')}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {wf.tags.map((tx) => (
            <Badge key={tx} tone="blue">
              #{tx}
            </Badge>
          ))}
        </div>
      </div>

      {triggerType === 'trigger.webhook' && (
        <div className="space-y-3 rounded-xl border border-neon-sky/25 bg-gradient-to-b from-neon-sky/10 to-transparent p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-neon-sky">
            <Webhook className="h-4 w-4" /> {t('Webhook endpoint')}</div>
          <div className="flex items-center gap-1.5">
            <code className="flex-1 truncate rounded-lg bg-ink-950/70 px-2 py-1.5 font-mono text-[11px] text-ink-100">
              {wf.webhookUrl}
            </code>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => copy(wf.webhookUrl)}
              aria-label={t('Copy URL')}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-ink-400" />
            <code className="flex-1 truncate font-mono text-[11px] text-ink-300">
              {secret ?? 'whsec_••••••••••••••••'}
            </code>
            <button
              className="text-[11px] text-neon-sky hover:underline"
              onClick={() => (secret ? copy(secret) : void reveal())}
            >
              {secret ? t('Copy') : t('Reveal')}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg bg-ink-950/80 p-2 font-mono text-[10.5px] leading-relaxed text-ink-300">
            {curl}
          </pre>
          <p className="text-[11px] text-ink-400">{t('Sign with')} 
            <span className="font-mono text-ink-200">{'X-Rayza-Signature: t=…,v1=HMAC-SHA256(secret, "t.body")'}</span>{t('. Repeated Idempotency-Key values return the original run.')}</p>
        </div>
      )}

      {wf.schedule && (
        <div className="space-y-2 rounded-xl border border-violet-400/25 bg-gradient-to-b from-violet-500/10 to-transparent p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-violet-300">
            <CalendarClock className="h-4 w-4" />{' '}
            <span className="font-mono">{wf.schedule.cron}</span>{' '}
            <span className="text-ink-400">{wf.schedule.timezone}</span>
          </div>
          {wf.schedule.upcoming.map((u) => (
            <div key={u} className="flex items-center justify-between text-[11px]">
              <span className="text-ink-400">{t('Next')}</span>
              <span className="font-mono text-ink-200">{dateTime(u)}</span>
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{t('Validation')}</div>
        {issues.length === 0 ? (
          <div className="rounded-lg bg-emerald-400/10 px-3 py-2 text-xs text-emerald-200 ring-1 ring-emerald-400/30">{t('Ready to publish. No problems found.')}</div>
        ) : (
          <div className="space-y-1.5">
            {issues.map((i, k) => (
              <div
                key={k}
                className={cn(
                  'flex gap-2 rounded-lg px-3 py-2 text-xs ring-1',
                  i.level === 'error'
                    ? 'bg-rose-500/10 text-rose-200 ring-rose-500/30'
                    : 'bg-amber-400/10 text-amber-200 ring-amber-400/30',
                )}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {tr(i.message)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
