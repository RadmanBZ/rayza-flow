import { NODE_CATALOG, type NodeCategory } from '@rayza-flow/core';
import { Search } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Icon } from '@/components/ui';
import { t, tr } from '@/lib/i18n';

const GROUPS: { key: NodeCategory; label: string }[] = [
  { key: 'trigger', label: 'Triggers' },
  { key: 'action', label: 'Actions' },
  { key: 'ai', label: 'AI' },
  { key: 'logic', label: 'Flow & data' },
  { key: 'rayza', label: 'RAYZA apps' },
];

export function Palette({
  onAdd,
  hasTrigger,
}: {
  onAdd: (type: string) => void;
  hasTrigger: boolean;
}) {
  const [q, setQ] = useState('');
  const items = NODE_CATALOG.filter(
    (n) => !q || `${n.label} ${n.description}`.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search nodes')}
            className="h-9 w-full rounded-xl border border-ink-600/60 bg-ink-900/70 ps-8 pe-3 text-xs text-white placeholder:text-ink-400 focus:border-neon-sky/60 focus:outline-none"
          />
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        {GROUPS.map((g) => {
          const nodes = items.filter((n) => n.category === g.key);
          if (!nodes.length) return null;
          return (
            <div key={g.key}>
              <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-400">
                {tr(g.label)}
              </div>
              <div className="space-y-1.5">
                {nodes.map((n, i) => {
                  const blocked = g.key === 'trigger' && hasTrigger;
                  return (
                    <motion.button
                      key={n.type}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.03 }}
                      draggable={!blocked}
                      disabled={blocked}
                      title={blocked ? t('A workflow has one trigger') : tr(n.description)}
                      onDragStart={(e) => {
                        const ev = e as unknown as React.DragEvent;
                        ev.dataTransfer.setData('application/rayza-node', n.type);
                        ev.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() => onAdd(n.type)}
                      className="group flex w-full cursor-grab items-center gap-2.5 rounded-xl border border-ink-700/60 bg-ink-850/70 p-2 text-start transition hover:border-neon-blue/50 hover:bg-ink-800 active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg"
                        style={{
                          background: `${n.accent}1f`,
                          color: n.accent,
                          boxShadow: `inset 0 0 0 1px ${n.accent}44`,
                        }}
                      >
                        <Icon name={n.icon} className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-ink-100">
                          {tr(n.label)}
                        </span>
                        <span className="block truncate text-[10.5px] text-ink-400">
                          {tr(n.description)}
                        </span>
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
