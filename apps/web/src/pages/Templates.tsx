import { getNodeDefinition, TEMPLATES, type WorkflowTemplate } from '@rayza-flow/core';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, FilePlus2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Page } from '@/components/Shell';
import { Badge, Button, Card, Icon, PageHeader, stagger } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { t, tr } from '@/lib/i18n';

function MiniGraph({ t }: { t: WorkflowTemplate }) {
  const xs = t.graph.nodes.map((n) => n.position.x);
  const ys = t.graph.nodes.map((n) => n.position.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX + 1;
  const h = Math.max(...ys) - minY + 1;
  const px = (x: number) => 20 + ((x - minX) / w) * 260;
  const py = (y: number) => 50 + ((y - minY) / Math.max(h, 1)) * (h > 1 ? 60 : 0);
  return (
    <svg viewBox="0 0 300 160" className="h-full w-full">
      {t.graph.edges.map((e) => {
        const a = t.graph.nodes.find((n) => n.id === e.source)!;
        const b = t.graph.nodes.find((n) => n.id === e.target)!;
        const d = `M${px(a.position.x) + 12},${py(a.position.y)} C${px(a.position.x) + 40},${py(a.position.y)} ${px(b.position.x) - 30},${py(b.position.y)} ${px(b.position.x) - 12},${py(b.position.y)}`;
        return (
          <path
            key={e.id}
            d={d}
            fill="none"
            stroke={
              e.sourceHandle === 'false'
                ? '#fb7185'
                : e.sourceHandle === 'true'
                  ? '#34d399'
                  : '#3b82f6'
            }
            strokeWidth="2"
            strokeOpacity=".7"
            strokeDasharray="5 4"
            className="[animation:dash_1s_linear_infinite]"
          />
        );
      })}
      {t.graph.nodes.map((n) => {
        const def = getNodeDefinition(n.type);
        return (
          <g key={n.id}>
            <circle
              cx={px(n.position.x)}
              cy={py(n.position.y)}
              r="14"
              fill="#0a1634"
              stroke={def?.accent}
              strokeWidth="1.5"
            />
            <circle
              cx={px(n.position.x)}
              cy={py(n.position.y)}
              r="5"
              fill={def?.accent}
              style={{ filter: `drop-shadow(0 0 6px ${def?.accent})` }}
            />
          </g>
        );
      })}
    </svg>
  );
}

export default function Templates() {
  const nav = useNavigate();
  const create = useMutation({
    mutationFn: (tx: WorkflowTemplate | null) =>
      api.post<{ id: string }>(
        '/workflows',
        tx ? { name: tx.name, templateId: tx.id } : { name: 'Untitled workflow' },
      ),
    onSuccess: (r) => nav(`/workflows/${r.id}`),
    onError: (e) => toast.error((e as ApiError).message),
  });
  return (
    <Page>
      <PageHeader
        eyebrow={t('Build')}
        title={t('Start from a template')}
        subtitle={t(
          'Production-shaped workflows for RAYZA CRM, RAYZA ERP and Gemini. Every template passes the same validation as a hand-built flow.'
        )}
        actions={
          <Button
            icon={<FilePlus2 className="h-4 w-4" />}
            onClick={() => create.mutate(null)}
            loading={create.isPending && !create.variables}
          >{t('Blank workflow')}</Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {TEMPLATES.map((tx, i) => (
          <Card
            key={tx.id}
            glow
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={stagger(i, 0.06)}
            whileHover={{ y: -4 }}
            className="group flex flex-col overflow-hidden"
          >
            <div className="relative h-36 border-b border-ink-700/50 bg-[radial-gradient(70%_80%_at_50%_30%,rgb(59_130_246/0.18),transparent)]">
              <div className="grid-bg absolute inset-0 opacity-40" />
              <motion.div className="relative h-full" whileHover={{ scale: 1.03 }}>
                <MiniGraph t={tx} />
              </motion.div>
            </div>
            <div className="flex flex-1 flex-col p-5">
              <h3 className="font-semibold text-white">{tr(tx.name)}</h3>
              <p className="mt-1 flex-1 text-sm text-ink-300">{tr(tx.description)}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {[...new Set(tx.graph.nodes.map((n) => n.type))].map((ty) => {
                  const d = getNodeDefinition(ty);
                  return (
                    <span
                      key={ty}
                      className="inline-flex items-center gap-1 rounded-md bg-ink-800/80 px-1.5 py-0.5 text-[10.5px] text-ink-200 ring-1 ring-ink-600/50"
                    >
                      <span style={{ color: d?.accent }}>
                        <Icon name={d?.icon ?? 'Box'} className="h-3 w-3" />
                      </span>
                      {tr(d?.label)}
                    </span>
                  );
                })}
              </div>
              <div className="mt-4 flex items-center justify-between">
                <div className="flex gap-1">
                  {tx.tags.map((tag) => (
                    <Badge key={tag} tone="blue">
                      #{tag}
                    </Badge>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  loading={create.isPending && create.variables?.id === tx.id}
                  onClick={() => create.mutate(tx)}
                >{t('Use')} <ArrowRight className='h-3.5 w-3.5 rtl:-scale-x-100' />
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </Page>
  );
}
