import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Lock, Mail, RotateCcw, ShieldCheck, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Wordmark } from '@/components/Logo';
import { Button, Input } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Me } from '@/lib/types';
import { t, tr } from '@/lib/i18n';
import { LangSwitch } from '@/components/LangSwitch';

const NODES = [
  { x: 40, y: 150, label: 'Webhook', c: '#38bdf8' },
  { x: 200, y: 80, label: 'Gemini', c: '#c084fc' },
  { x: 200, y: 220, label: 'Transform', c: '#34d399' },
  { x: 360, y: 150, label: 'IF', c: '#fbbf24' },
  { x: 520, y: 80, label: 'RAYZA CRM', c: '#3b82f6' },
  { x: 520, y: 220, label: 'Email', c: '#f472b6' },
];
const EDGES = [
  [0, 1],
  [0, 2],
  [1, 3],
  [2, 3],
  [3, 4],
  [3, 5],
];

function HeroGraph() {
  return (
    <svg viewBox="0 0 620 300" className="w-full">
      <defs>
        <linearGradient id="edge" x1="0" x2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
        <filter id="glow">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {EDGES.map(([a, b], i) => {
        const A = NODES[a!]!;
        const B = NODES[b!]!;
        const d = `M${A.x + 50},${A.y} C${A.x + 110},${A.y} ${B.x - 60},${B.y} ${B.x},${B.y}`;
        return (
          <g key={i}>
            <path d={d} fill="none" stroke="url(#edge)" strokeOpacity=".35" strokeWidth="2" />
            <motion.circle
              r="4"
              fill="#7dd3fc"
              filter="url(#glow)"
              initial={{ offsetDistance: '0%' }}
              animate={{ offsetDistance: '100%' }}
              transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.35, ease: 'easeInOut' }}
              style={{ offsetPath: `path("${d}")` }}
            />
          </g>
        );
      })}
      {NODES.map((n, i) => (
        <motion.g
          key={n.label}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 + i * 0.08 }}
        >
          <rect
            x={n.x - 10}
            y={n.y - 20}
            width="110"
            height="40"
            rx="12"
            fill="#0a1634"
            stroke={n.c}
            strokeOpacity=".6"
          />
          <circle cx={n.x + 8} cy={n.y} r="6" fill={n.c} filter="url(#glow)" />
          <text
            x={n.x + 22}
            y={n.y + 4}
            fill="#e3e9f7"
            fontSize="12"
            fontFamily="Inter Variable, sans-serif"
            fontWeight="600"
          >
            {tr(n.label)}
          </text>
        </motion.g>
      ))}
    </svg>
  );
}

export function LoginPage() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState('admin@rayza.demo');
  const [password, setPassword] = useState('Rayza-Demo-2026');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (me) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await api.post<Me>('/auth/login', { email, password });
      qc.setQueryData(['me'], user);
      nav((loc.state as { from?: string } | null)?.from ?? '/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative grid min-h-screen overflow-hidden lg:grid-cols-[1.15fr_1fr]">
      <div className="pointer-events-none absolute -start-40 top-1/3 h-[480px] w-[480px] rounded-full bg-neon-blue/20 blur-[120px]" />
      <div className="pointer-events-none absolute -end-20 -top-20 h-[420px] w-[420px] rounded-full bg-neon-violet/20 blur-[120px]" />

      <section className="relative hidden flex-col justify-between border-e border-ink-700/40 p-12 lg:flex">
        <div className="grid-bg absolute inset-0 opacity-40 [mask-image:radial-gradient(70%_60%_at_50%_45%,#000,transparent)]" />
        <div className="relative">
          <Wordmark />
        </div>
        <div className="relative">
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-lg text-[44px] font-semibold leading-[1.08] tracking-tight text-white"
          >{t('Automations that')} <span className="text-gradient">{t('never drop a beat.')}</span>
          </motion.h1>
          <p className="mt-4 max-w-md text-base text-ink-300">{t(
            'Durable workflows with retries, idempotency and a dead-letter queue, wired into RAYZA CRM, RAYZA ERP and Gemini.'
          )}</p>
          <div className="mt-10 max-w-xl">
            <HeroGraph />
          </div>
        </div>
        <div className="relative grid max-w-xl grid-cols-3 gap-4">
          {[
            { icon: ShieldCheck, t: 'Exactly-once side effects', d: 'Idempotency keys per step' },
            { icon: RotateCcw, t: 'Replay from failure', d: 'Resume at the failed step' },
            { icon: Zap, t: 'Live run logs', d: 'Streamed over SSE' },
          ].map((f) => (
            <div key={f.t} className="glass rounded-xl p-3">
              <f.icon className="mb-2 h-4 w-4 text-neon-sky" />
              <div className="text-xs font-semibold text-white">{f.t}</div>
              <div className="text-[11px] text-ink-400">{f.d}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="relative flex items-center justify-center p-6">
        <LangSwitch tone="dark" className="absolute end-5 top-5 z-10" />
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-sm"
        >
          <div className="mb-8 flex justify-center lg:hidden">
            <Wordmark />
          </div>
          <div className="glass glow-border rounded-3xl p-7">
            <h2 className="text-xl font-semibold text-white">{t('Welcome back')}</h2>
            <p className="mt-1 text-sm text-ink-300">{t('Sign in to your automation workspace.')}</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <div className="relative">
                <Mail className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <Input
                  className="ps-9"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder='you@company.com'
                  aria-label={t('Email')}
                />
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <Input
                  className="ps-9"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('Password')}
                  aria-label={t('Password')}
                />
              </div>
              {error && (
                <motion.p
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300 ring-1 ring-rose-500/30"
                >
                  {error}
                </motion.p>
              )}
              <Button variant="primary" size="lg" className="w-full" loading={busy}>{t('Sign in')} <ArrowRight className='h-4 w-4 rtl:-scale-x-100' />
              </Button>
            </form>
            <div className="mt-6 rounded-xl border border-dashed border-ink-600/70 p-3 text-[11px] text-ink-300">{t('Demo:')} <span className="font-mono text-ink-100">admin@rayza.demo</span>/{' '}
              <span className="font-mono text-ink-100">Rayza-Demo-2026</span>
            </div>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
