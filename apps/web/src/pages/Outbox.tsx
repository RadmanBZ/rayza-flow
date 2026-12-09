import { useQuery } from '@tanstack/react-query';
import { Mail, Send } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Page } from '@/components/Shell';
import { Badge, Card, EmptyState, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ago, dateTime } from '@/lib/format';
import { t } from '@/lib/i18n';

interface Mail {
  id: string;
  idempotencyKey: string;
  runId: string | null;
  to: string;
  subject: string;
  body: string;
  transport: string;
  createdAt: string;
  workflowName: string | null;
}

export default function Outbox() {
  const q = useQuery({
    queryKey: ['outbox'],
    queryFn: () => api.get<Mail[]>('/outbox'),
    refetchInterval: 15_000,
  });
  const [sel, setSel] = useState<string | null>(null);
  const mail = q.data?.find((m) => m.id === sel) ?? q.data?.[0];
  return (
    <Page>
      <PageHeader
        eyebrow={t('Operate')}
        title={t('Outbox')}
        subtitle={t(
          'Every email a workflow sends, keyed by run and step. A retried step finds its key here and does not send twice.'
        )}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[400px_1fr]">
        <Card className="max-h-[70vh] overflow-y-auto p-2">
          {q.isLoading &&
            Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="m-2 h-14" />)}
          {q.data?.map((m) => (
            <button
              key={m.id}
              onClick={() => setSel(m.id)}
              className={cn(
                'flex w-full gap-3 rounded-xl px-3 py-3 text-start transition',
                mail?.id === m.id
                  ? 'bg-gradient-to-r from-neon-blue/20 to-transparent ring-1 ring-neon-blue/30'
                  : 'hover:bg-ink-800/60',
              )}
            >
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-pink-500/15 text-pink-300 ring-1 ring-pink-400/30">
                <Mail className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2">
                  <span className="truncate text-sm font-medium text-white">{m.to}</span>
                  <span className="shrink-0 text-[11px] text-ink-400">{ago(m.createdAt)}</span>
                </div>
                <div className="truncate text-xs text-ink-300">{m.subject}</div>
              </div>
            </button>
          ))}
          {q.data?.length === 0 && <EmptyState icon="Mail" title={t('No emails yet')} />}
        </Card>
        <AnimatePresence mode="wait">
          {mail && (
            <Card
              key={mail.id}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              className="p-6"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="cyan">
                  <Send className='h-3 w-3 rtl:-scale-x-100' /> {mail.transport}
                </Badge>
                {mail.workflowName && <Badge tone="blue">{mail.workflowName}</Badge>}
              </div>
              <h2 className="mt-4 text-xl font-semibold text-white">{mail.subject}</h2>
              <div className="mt-2 grid gap-1 text-xs text-ink-300">
                <span>{t('To')} <span className="text-ink-100">{mail.to}</span>
                </span>
                <span>{dateTime(mail.createdAt)}</span>
                <span className="font-mono text-ink-400">{t('key {idempotencyKey}', {
                    idempotencyKey: mail.idempotencyKey
                  })}</span>
              </div>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="mt-6 whitespace-pre-wrap rounded-2xl border border-ink-700/60 bg-ink-950/50 p-5 text-sm leading-relaxed text-ink-100"
              >
                {mail.body}
              </motion.div>
              {mail.runId && (
                <Link
                  to={`/runs/${mail.runId}`}
                  className="mt-4 inline-block text-xs text-neon-sky hover:underline"
                >{t('Open the run that sent this →')}</Link>
              )}
            </Card>
          )}
        </AnimatePresence>
      </div>
    </Page>
  );
}
