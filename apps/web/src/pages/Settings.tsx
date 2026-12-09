import { useQuery } from '@tanstack/react-query';
import { ScrollText, Users } from 'lucide-react';
import { Page } from '@/components/Shell';
import { Avatar, Badge, Card, CardHeader, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { ago } from '@/lib/format';
import { t, tr } from '@/lib/i18n';

interface U {
  id: string;
  name: string;
  email: string;
  role: string;
  lastLoginAt: string | null;
}
interface A {
  id: number;
  action: string;
  target: string | null;
  createdAt: string;
  actor: string | null;
}

const ROLE_INFO: Record<string, string> = {
  owner: 'Everything, including connections and audit',
  editor: 'Build, publish, run and replay workflows',
  viewer: 'Read-only dashboards, runs and logs',
};

export default function Settings() {
  const { me } = useAuth();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<U[]>('/users') });
  const audit = useQuery({
    queryKey: ['audit'],
    queryFn: () => api.get<A[]>('/audit'),
    enabled: can(me, 'owner'),
  });
  return (
    <Page>
      <PageHeader
        eyebrow={t('Admin')}
        title={t('Team & audit')}
        subtitle={t(
          'Three roles enforced on every API route, and an append-only audit trail the database refuses to edit.'
        )}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            icon={<Users className="h-4 w-4" />}
            title={t('Members')}
            subtitle={t('{length} people', {
              length: users.data?.length ?? 0
            })}
          />
          <div className="space-y-2 px-4 pb-4">
            {users.isLoading && <Skeleton className="h-16" />}
            {users.data?.map((u) => (
              <div
                key={u.id}
                className="flex items-center gap-3 rounded-xl bg-ink-850/60 px-3 py-3 ring-1 ring-ink-700/60"
              >
                <Avatar name={u.name} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-white">{u.name}</div>
                  <div className="truncate text-xs text-ink-400">{u.email}</div>
                </div>
                <div className="text-end">
                  <Badge
                    tone={u.role === 'owner' ? 'violet' : u.role === 'editor' ? 'blue' : 'default'}
                  >
                    {tr(u.role)}
                  </Badge>
                  <div className="mt-1 hidden text-[11px] text-ink-400 sm:block">
                    {tr(ROLE_INFO[u.role])}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader
            icon={<ScrollText className="h-4 w-4" />}
            title={t('Audit log')}
            subtitle={t('Latest 100 events')}
          />
          <div className="max-h-[520px] overflow-y-auto px-4 pb-4">
            {!can(me, 'owner') && (
              <p className="text-sm text-ink-400">{t('Only owners can read the audit log.')}</p>
            )}
            {audit.data?.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-3 border-b border-ink-700/40 py-2.5 text-sm last:border-0"
              >
                <span className="w-36 shrink-0 font-mono text-xs text-neon-sky">{a.action}</span>
                <span className="min-w-0 flex-1 truncate text-ink-200">
                  {a.actor ?? t('system')}{' '}
                  {a.target && (
                    <span className="font-mono text-xs text-ink-400">{a.target.slice(0, 36)}</span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-ink-400">{ago(a.createdAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Page>
  );
}
