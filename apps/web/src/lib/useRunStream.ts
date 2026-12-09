import { useQueryClient } from '@tanstack/react-query';
import { openEventSource } from './demo';
import { useEffect, useState } from 'react';
import type { RunEvent } from './types';

/** Live log for one run via SSE; resumes with Last-Event-ID on reconnect. */
export function useRunStream(runId: string | null | undefined) {
  const qc = useQueryClient();
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    setEvents([]);
    setStatus(null);
    if (!runId) return;
    const es = openEventSource(`/api/runs/${runId}/stream`);
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) return;
      t = setTimeout(() => {
        t = null;
        void qc.invalidateQueries({ queryKey: ['run', runId] });
      }, 250);
    };
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener('log', (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as RunEvent;
      setEvents((xs) => (xs.some((x) => x.id === ev.id) ? xs : [...xs, ev]));
      refresh();
    });
    es.addEventListener('status', (e) => {
      setStatus((JSON.parse((e as MessageEvent).data) as { status: string }).status);
      refresh();
    });
    return () => {
      es.close();
      if (t) clearTimeout(t);
    };
  }, [runId, qc]);

  return { events, status, connected };
}
