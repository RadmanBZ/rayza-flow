import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { api } from './api';
import type { Me } from './types';

const Ctx = createContext<{ me: Me | null; loading: boolean; refresh: () => void }>({
  me: null,
  loading: true,
  refresh: () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/auth/me'),
    retry: false,
    staleTime: 60_000,
  });
  useEffect(() => {
    const h = () => qc.setQueryData(['me'], null);
    window.addEventListener('rayza:unauthorized', h);
    return () => window.removeEventListener('rayza:unauthorized', h);
  }, [qc]);
  return (
    <Ctx.Provider
      value={{ me: q.data ?? null, loading: q.isLoading, refresh: () => void q.refetch() }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);

export function can(me: Me | null, role: Me['role']): boolean {
  const rank = { viewer: 0, editor: 1, owner: 2 };
  return !!me && rank[me.role] >= rank[role];
}
