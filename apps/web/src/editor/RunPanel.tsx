import { ExternalLink, X } from 'lucide-react';
import { Link } from 'react-router';
import { LogStream } from '@/components/LogStream';
import { StatusBadge, StatusDot } from '@/components/ui';
import { duration } from '@/lib/format';
import type { RunDetail } from '@/lib/types';
import { useRunStream } from '@/lib/useRunStream';
import { t } from '@/lib/i18n';

export function RunPanel({
  runId,
  run,
  onClose,
  onSelect,
}: {
  runId: string;
  run?: RunDetail;
  onClose: () => void;
  onSelect: (nodeId: string) => void;
}) {
  const { events, connected } = useRunStream(runId);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-ink-700/60 px-4 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-ink-200">{t('Test run')}</span>
        <span className="font-mono text-[11px] text-ink-400">{runId.slice(0, 8)}</span>
        {run && <StatusBadge status={run.status} />}
        {run?.durationMs != null && (
          <span className="text-[11px] text-ink-300">{duration(run.durationMs)}</span>
        )}
        <span className={connected ? 'text-[10px] text-emerald-300' : 'text-[10px] text-ink-400'}>
          ● {connected ? t('streaming') : t('connecting')}
        </span>
        <Link
          to={`/runs/${runId}`}
          className="ms-auto flex items-center gap-1 text-xs text-neon-sky hover:underline"
        >{t('Open run')} <ExternalLink className="h-3 w-3" />
        </Link>
        <button
          onClick={onClose}
          className="rounded-lg p-1 text-ink-300 hover:bg-ink-800"
          aria-label={t('Close run panel')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-60 shrink-0 overflow-y-auto border-e border-ink-700/60 p-2 sm:block">
          {run?.steps.map((s) => (
            <button
              key={s.id}
              onClick={() => onSelect(s.nodeId)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-xs hover:bg-ink-800/70"
            >
              <StatusDot status={s.status} />
              <span className="flex-1 truncate text-ink-100">{s.nodeName}</span>
              <span className="font-mono text-[10px] text-ink-400">
                {s.status === 'skipped' ? t('skip') : duration(s.durationMs)}
              </span>
            </button>
          ))}
        </div>
        <LogStream events={events} className="min-w-0 flex-1 py-2" />
      </div>
    </div>
  );
}
