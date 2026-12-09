import { CREDENTIAL_TYPES, type CredentialType } from '@rayza-flow/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Lock, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Page } from '@/components/Shell';
import {
  Badge,
  Button,
  Card,
  Field,
  Icon,
  Input,
  PageHeader,
  Select,
  Skeleton,
  stagger,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { ago } from '@/lib/format';
import type { Credential } from '@/lib/types';
import { t, tr } from '@/lib/i18n';

const META: Record<
  CredentialType,
  {
    label: string;
    icon: string;
    accent: string;
    fields: { key: string; label: string; secret?: boolean; placeholder?: string }[];
  }
> = {
  rayza_crm: {
    label: 'RAYZA CRM',
    icon: 'Users',
    accent: '#3b82f6',
    fields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://crm.example.com' },
      { key: 'token', label: 'API token', secret: true },
    ],
  },
  rayza_erp: {
    label: 'RAYZA ERP',
    icon: 'Boxes',
    accent: '#6366f1',
    fields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://erp.example.com' },
      { key: 'email', label: 'Service account email' },
      { key: 'password', label: 'Password', secret: true },
    ],
  },
  http_bearer: {
    label: 'Bearer token',
    icon: 'KeyRound',
    accent: '#22d3ee',
    fields: [{ key: 'token', label: 'Token', secret: true }],
  },
  http_header: {
    label: 'API key header',
    icon: 'Globe',
    accent: '#38bdf8',
    fields: [
      { key: 'name', label: 'Header name', placeholder: 'X-Api-Key' },
      { key: 'value', label: 'Value', secret: true },
    ],
  },
  smtp: {
    label: 'SMTP',
    icon: 'Mail',
    accent: '#f472b6',
    fields: [
      {
        key: 'url',
        label: 'SMTP URL',
        secret: true,
        placeholder: 'smtps://user:pass@smtp.example.com',
      },
    ],
  },
  gemini: {
    label: 'Gemini API key',
    icon: 'Sparkles',
    accent: '#c084fc',
    fields: [{ key: 'apiKey', label: 'API key', secret: true }],
  },
};

export default function Connections() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['credentials'],
    queryFn: () => api.get<Credential[]>('/credentials'),
  });
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<CredentialType>('rayza_crm');
  const [name, setName] = useState('');
  const [data, setData] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: () => api.post('/credentials', { name, type, data }),
    onSuccess: () => {
      toast.success(t('Connection saved and encrypted'));
      setOpen(false);
      setName('');
      setData({});
      void qc.invalidateQueries({ queryKey: ['credentials'] });
    },
    onError: (e) => toast.error((e as ApiError).message),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/credentials/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['credentials'] }),
  });

  return (
    <Page>
      <PageHeader
        eyebrow={t('Build')}
        title={t('Connections')}
        subtitle={t(
          'Secrets are sealed with AES-256-GCM before they reach the database and are only decrypted inside a worker, for the step that uses them.'
        )}
        actions={
          can(me, 'owner') && (
            <Button
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setOpen(true)}
            >{t('Add connection')}</Button>
          )
        }
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {q.isLoading &&
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
        {q.data?.map((c, i) => {
          const m = META[c.type as CredentialType];
          return (
            <Card
              key={c.id}
              glow
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={stagger(i)}
              whileHover={{ y: -3 }}
              className="p-5"
            >
              <div className="flex items-start gap-3">
                <div
                  className="grid h-11 w-11 place-items-center rounded-xl"
                  style={{
                    background: `${m?.accent}22`,
                    color: m?.accent,
                    boxShadow: `inset 0 0 0 1px ${m?.accent}55, 0 0 22px -8px ${m?.accent}`,
                  }}
                >
                  <Icon name={m?.icon ?? 'KeyRound'} className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-white">{c.name}</div>
                  <div className="text-xs text-ink-400">{tr(m?.label) ?? c.type}</div>
                </div>
                {can(me, 'owner') && (
                  <button
                    onClick={() => del.mutate(c.id)}
                    className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-500/10 hover:text-rose-300"
                    aria-label={t('Delete')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="mt-4 space-y-1.5 text-xs">
                {Object.entries(c.publicData).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <span className="text-ink-400">{k}</span>
                    <span className="truncate font-mono text-ink-200">{v}</span>
                  </div>
                ))}
                <div className="flex justify-between gap-3">
                  <span className="text-ink-400">{t('secret')}</span>
                  <span className="flex items-center gap-1 font-mono text-emerald-300">
                    <Lock className="h-3 w-3" /> {t('sealed')}</span>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-ink-700/50 pt-3 text-[11px] text-ink-400">
                <span>{t('used {ago}', {
                    ago: ago(c.lastUsedAt)
                  })}</span>
                <Badge tone="blue">
                  {t(c.usedBy === 1 ? '{usedBy} workflow' : '{usedBy} workflows', {
                    usedBy: c.usedBy
                  })}
                </Badge>
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6 flex items-start gap-3 p-5">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
        <p className="text-sm text-ink-300">{t('The vault key is derived with HKDF from')} 
          <span className="font-mono text-ink-100">{t('VAULT_KEY')}</span>{t(
          '; each secret has its own random IV and an authentication tag, so tampering is detected. The API never returns a secret after it is saved; only non-sensitive fields like base URLs are shown.'
        )}</p>
      </Card>

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-50 grid place-items-end bg-ink-950/70 backdrop-blur-sm sm:place-items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="glass glow-border w-full max-w-md rounded-t-3xl p-6 sm:rounded-3xl"
            >
              <div className="mb-5 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                  <KeyRound className="h-5 w-5 text-neon-sky" /> {t('New connection')}</h3>
                <button
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1 text-ink-300"
                  aria-label={t('Close')}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-4">
                <Field label={t('Type')}>
                  <Select
                    value={type}
                    onChange={(e) => {
                      setType(e.target.value as CredentialType);
                      setData({});
                    }}
                  >
                    {CREDENTIAL_TYPES.map((tx) => (
                      <option key={tx} value={tx}>
                        {tr(META[tx].label)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('Name')}>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('Production CRM')}
                  />
                </Field>
                {META[type].fields.map((f) => (
                  <Field key={f.key} label={tr(f.label)}>
                    <Input
                      type={f.secret ? 'password' : 'text'}
                      value={data[f.key] ?? ''}
                      onChange={(e) => setData({ ...data, [f.key]: e.target.value })}
                      placeholder={tr(f.placeholder)}
                      autoComplete="off"
                    />
                  </Field>
                ))}
                <Button
                  variant="primary"
                  className="w-full"
                  loading={create.isPending}
                  onClick={() => create.mutate()}
                >{t('Save encrypted')}</Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Page>
  );
}
