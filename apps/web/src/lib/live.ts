import { useQueryClient } from '@tanstack/react-query';
import { openEventSource } from './demo';
import { useEffect, useRef, useState } from 'react';

export interface RunNotice {
  runId: string;
  workflowId: string;
  status: string;
}

/**
 * Subscribe to the global run feed. Lists and the dashboard are invalidated
 * (debounced) instead of patched by hand, so the server stays the source of truth.
 */
export function useLiveFeed(onNotice?: (n: RunNotice) => void) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  const cb = useRef(onNotice);
  useEffect(() => {
    cb.current = onNotice;
  }, [onNotice]);

  useEffect(() => {
    const es = openEventSource('/api/stream');
    let timer: ReturnType<typeof setTimeout> | null = null;
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener('run', (e) => {
      const n = JSON.parse((e as MessageEvent).data) as RunNotice;
      cb.current?.(n);
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void qc.invalidateQueries({ queryKey: ['runs'] });
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        void qc.invalidateQueries({ queryKey: ['dead-letters'] });
        void qc.invalidateQueries({ queryKey: ['workflows'] });
      }, 800);
    });
    return () => {
      es.close();
      if (timer) clearTimeout(timer);
    };
  }, [qc]);
  return connected;
}
