import { getNodeDefinition, isTrigger } from '@rayza-flow/core';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { motion } from 'motion/react';
import { memo } from 'react';
import { Icon } from '@/components/ui';
import { cn } from '@/lib/cn';
import { duration } from '@/lib/format';
import { t, tr } from '@/lib/i18n';

export type FlowNodeData = {
  type: string;
  name: string;
  disabled?: boolean;
  issue?: 'error' | 'warning';
  run?: { status: string; attempt: number; durationMs: number | null; branch: string | null };
  subtitle?: string;
  vertical?: boolean;
};

export type FlowNodeT = Node<FlowNodeData, 'flow'>;

const RING: Record<string, string> = {
  succeeded: 'ring-emerald-400/70 shadow-[0_0_24px_-4px_rgb(52_211_153/0.7)]',
  failed: 'ring-rose-400/80 shadow-[0_0_24px_-4px_rgb(251_113_133/0.8)]',
  running: 'ring-neon-cyan shadow-[0_0_30px_-2px_rgb(34_211_238/0.9)]',
  retrying: 'ring-amber-400/80 shadow-[0_0_24px_-4px_rgb(251_191_36/0.8)]',
  waiting: 'ring-amber-400/60',
  skipped: 'opacity-45',
};

function FlowNodeImpl({ data, selected }: NodeProps<FlowNodeT>) {
  const def = getNodeDefinition(data.type);
  const accent = def?.accent ?? '#3b82f6';
  const outputs = def?.outputs ?? ['main'];
  const trigger = isTrigger(data.type);
  const run = data.run;
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
      className={cn(
        'group relative w-[220px] rounded-2xl bg-gradient-to-b from-ink-800/95 to-ink-900/95 ring-1 backdrop-blur transition-shadow',
        selected
          ? 'ring-2 ring-neon-sky shadow-[0_0_0_4px_rgb(56_189_248/0.15),0_18px_40px_-12px_rgb(0_0_0/0.8)]'
          : 'ring-ink-600/60 shadow-[0_14px_34px_-14px_rgb(0_0_0/0.9)]',
        run && RING[run.status],
        data.disabled && 'opacity-50 grayscale',
      )}
    >
      <div
        className="absolute inset-x-0 top-0 h-[3px] rounded-t-2xl"
        style={{ background: `linear-gradient(90deg, ${accent}, transparent)` }}
      />
      {!trigger && (
        <Handle
          type="target"
          position={data.vertical ? Position.Top : Position.Left}
          className={data.vertical ? '!-top-[7px]' : '!-left-[7px]'}
        />
      )}
      <div className="flex items-center gap-3 p-3">
        <div
          className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl"
          style={{
            background: `linear-gradient(135deg, ${accent}33, ${accent}10)`,
            boxShadow: `inset 0 0 0 1px ${accent}55, 0 0 18px -6px ${accent}`,
          }}
        >
          <span style={{ color: accent }}>
            <Icon name={def?.icon ?? 'Box'} className="h-5 w-5" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-white">{data.name}</div>
          <div className="truncate text-[11px] text-ink-400">
            {data.subtitle ?? tr(def?.label) ?? data.type}
          </div>
        </div>
        {trigger && (
          <span className="rounded-md bg-neon-sky/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-neon-sky ring-1 ring-neon-sky/30">{t('Start')}</span>
        )}
        {data.issue && (
          <span
            className={cn(
              'h-2.5 w-2.5 shrink-0 rounded-full',
              data.issue === 'error'
                ? 'bg-rose-400 shadow-[0_0_8px_rgb(251_113_133)]'
                : 'bg-amber-400',
            )}
          />
        )}
      </div>
      {run && (
        <div className="flex items-center justify-between border-t border-ink-700/60 px-3 py-1.5 text-[10px]">
          <span
            className={cn(
              'font-semibold uppercase tracking-wider',
              run.status === 'succeeded'
                ? 'text-emerald-300'
                : run.status === 'failed'
                  ? 'text-rose-300'
                  : run.status === 'skipped'
                    ? 'text-ink-400'
                    : 'text-amber-300',
            )}
          >
            {tr(run.status)}
            {run.attempt > 1 && t(' · try {attempt}', {
              attempt: run.attempt
            })}
          </span>
          <span className="font-mono text-ink-300">
            {run.branch ? `→ ${run.branch}` : duration(run.durationMs)}
          </span>
        </div>
      )}
      {outputs.length === 1 ? (
        <Handle
          type="source"
          position={data.vertical ? Position.Bottom : Position.Right}
          id="main"
          className={data.vertical ? '!-bottom-[7px]' : '!-right-[7px]'}
        />
      ) : data.vertical ? (
        outputs.map((o, i) => (
          <div
            key={o}
            className="absolute -bottom-[7px]"
            style={{ left: `${((i + 1) / (outputs.length + 1)) * 100}%` }}
          >
            <Handle
              type="source"
              position={Position.Bottom}
              id={o}
              className={cn(
                '!relative !bottom-0 !left-0 !translate-x-[-50%] !translate-y-0',
                o === 'true' ? '!border-emerald-400' : '!border-rose-400',
              )}
            />
            <span
              className={cn(
                'pointer-events-none absolute start-2 top-2 text-[10px] font-semibold',
                o === 'true' ? 'text-emerald-300' : 'text-rose-300',
              )}
            >
              {o}
            </span>
          </div>
        ))
      ) : (
        outputs.map((o, i) => (
          <div
            key={o}
            className="absolute -end-[7px]"
            style={{ top: `${((i + 1) / (outputs.length + 1)) * 100}%` }}
          >
            <Handle
              type="source"
              position={Position.Right}
              id={o}
              className={cn(
                '!relative !right-0 !top-0 !translate-y-[-50%]',
                o === 'true' ? '!border-emerald-400' : '!border-rose-400',
              )}
            />
            <span
              className={cn(
                'pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-[10px] font-semibold',
                o === 'true' ? 'text-emerald-300' : 'text-rose-300',
              )}
            >
              {o}
            </span>
          </div>
        ))
      )}
    </motion.div>
  );
}

export const FlowNode = memo(FlowNodeImpl);
