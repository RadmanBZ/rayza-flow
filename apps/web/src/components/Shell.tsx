import { DemoBanner } from './DemoBanner';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import {
  Activity,
  Bell,
  CalendarClock,
  Cpu,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu,
  Plus,
  Search,
  Settings,
  Workflow,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { useLiveFeed } from '@/lib/live';
import type { WorkflowSummary } from '@/lib/types';
import { Wordmark } from './Logo';
import { Avatar, Button, Kbd } from './ui';
import { isRtl, t, tr } from '@/lib/i18n';
import { LangSwitch } from './LangSwitch';

const NAV = [
  { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }] },
  {
    group: 'Build',
    items: [
      { to: '/workflows', label: 'Workflows', icon: Workflow },
      { to: '/templates', label: 'Templates', icon: LayoutTemplate },
      { to: '/connections', label: 'Connections', icon: KeyRound },
    ],
  },
  {
    group: 'Operate',
    items: [
      { to: '/runs', label: 'Runs', icon: Activity },
      { to: '/dead-letters', label: 'Dead letters', icon: Inbox, badge: 'dlq' },
      { to: '/schedules', label: 'Schedules', icon: CalendarClock },
      { to: '/outbox', label: 'Outbox', icon: Mail },
      { to: '/workers', label: 'Workers', icon: Cpu },
    ],
  },
  { group: 'Admin', items: [{ to: '/settings', label: 'Team & audit', icon: Settings }] },
];

function useDlqCount() {
  return useQuery({
    queryKey: ['dead-letters', 'count'],
    queryFn: () =>
      api.get<{ counts: { open: number } }>('/dead-letters?status=open').then((r) => r.counts.open),
    refetchInterval: 30_000,
  }).data;
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  const dlq = useDlqCount();
  return (
    <nav className="space-y-6">
      {NAV.map((g) => (
        <div key={g.group}>
          <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-400">
            {tr(g.group)}
          </div>
          <div className="space-y-0.5">
            {g.items.map((it) => (
              <NavLink
                key={it.to}
                to={it.to}
                end={it.to === '/'}
                onClick={onNavigate}
                className="group relative block"
              >
                {({ isActive }) => (
                  <div
                    className={cn(
                      'relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition',
                      isActive
                        ? 'text-white'
                        : 'text-ink-300 hover:bg-ink-800/60 hover:text-ink-100',
                    )}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="nav-active"
                        className="absolute inset-0 rounded-xl bg-gradient-to-r from-neon-blue/25 via-neon-blue/10 to-transparent ring-1 ring-inset ring-neon-blue/30"
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                      />
                    )}
                    {isActive && (
                      <motion.span
                        layoutId="nav-bar"
                        className="absolute -start-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-e-full bg-gradient-to-b from-neon-cyan to-neon-violet shadow-[0_0_12px_rgb(56_189_248)]"
                      />
                    )}
                    <it.icon
                      className={cn(
                        'relative h-[18px] w-[18px]',
                        isActive ? 'text-neon-sky' : 'text-ink-400 group-hover:text-ink-200',
                      )}
                    />
                    <span className="relative flex-1">{tr(it.label)}</span>
                    {it.badge === 'dlq' && !!dlq && (
                      <span className="relative rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300 ring-1 ring-rose-500/40">
                        {dlq}
                      </span>
                    )}
                  </div>
                )}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

function LiveIndicator({ connected }: { connected: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium',
        connected
          ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
          : 'border-ink-600 bg-ink-800 text-ink-300',
      )}
    >
      <span className="relative flex h-2 w-2">
        {connected && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
        )}
        <span
          className={cn(
            'relative inline-flex h-2 w-2 rounded-full',
            connected ? 'bg-emerald-400' : 'bg-ink-400',
          )}
        />
      </span>
      {connected ? t('Live') : t('Offline')}
    </div>
  );
}

function CommandPalette({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const nav = useNavigate();
  const wfs = useQuery({
    queryKey: ['workflows'],
    queryFn: () => api.get<WorkflowSummary[]>('/workflows'),
    enabled: open,
  });
  const go = (to: string) => {
    setOpen(false);
    nav(to);
  };
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center bg-ink-950/70 p-4 pt-[12vh] backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
        >
          <motion.div
            initial={{ y: -10, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -10, scale: 0.98 }}
            className="glass glow-border w-full max-w-xl overflow-hidden rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Command
              label={t('Command palette')}
              className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.18em] [&_[cmdk-group-heading]]:text-ink-400"
            >
              <div className="flex items-center gap-3 border-b border-ink-700/60 px-4">
                <Search className="h-4 w-4 text-neon-sky" />
                <Command.Input
                  autoFocus
                  placeholder={t('Search workflows, pages, actions…')}
                  className="h-14 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-ink-400"
                />
                <Kbd>{t('esc')}</Kbd>
              </div>
              <Command.List className="max-h-[50vh] overflow-auto p-2">
                <Command.Empty className="p-6 text-center text-sm text-ink-300">{t('Nothing found.')}</Command.Empty>
                <Command.Group heading={t('Workflows')}>
                  {(wfs.data ?? []).map((w) => (
                    <Command.Item
                      key={w.id}
                      value={`wf ${w.name}`}
                      onSelect={() => go(`/workflows/${w.id}`)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink-200 data-[selected=true]:bg-neon-blue/15 data-[selected=true]:text-white"
                    >
                      <Workflow className="h-4 w-4 text-neon-sky" />
                      {w.name}
                    </Command.Item>
                  ))}
                </Command.Group>
                <Command.Group heading={t('Go to')}>
                  {NAV.flatMap((g) => g.items).map((it) => (
                    <Command.Item
                      key={it.to}
                      value={`go ${it.label}`}
                      onSelect={() => go(it.to)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink-200 data-[selected=true]:bg-neon-blue/15 data-[selected=true]:text-white"
                    >
                      <it.icon className="h-4 w-4 text-ink-300" />
                      {tr(it.label)}
                    </Command.Item>
                  ))}
                </Command.Group>
              </Command.List>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const MOBILE_TABS = [
  { to: '/', label: 'Home', icon: LayoutDashboard },
  { to: '/workflows', label: 'Flows', icon: Workflow },
  { to: '/runs', label: 'Runs', icon: Activity },
  { to: '/dead-letters', label: 'DLQ', icon: Inbox },
];

export function Shell({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const [palette, setPalette] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const connected = useLiveFeed();
  const dlq = useDlqCount();
  const fullBleed = /^\/workflows\/[^/]+$/.test(loc.pathname);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((v) => !v);
      }
      if (e.key === 'Escape') setPalette(false);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const logout = async () => {
    await api.post('/auth/logout');
    window.location.href = `${import.meta.env.BASE_URL}login`;
  };

  return (
    <div className={cn('min-h-screen', !fullBleed && 'lg:ps-64')}>
      <DemoBanner />
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 start-0 z-30 hidden w-64 flex-col border-e border-ink-700/50 bg-gradient-to-b from-ink-900/90 via-ink-950/90 to-ink-950/95 backdrop-blur-xl lg:flex',
          fullBleed && 'lg:hidden',
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(60%_100%_at_30%_0%,rgb(59_130_246/0.18),transparent)]" />
        <div className="relative px-6 pb-6 pt-6">
          <Wordmark />
        </div>
        <div className="relative flex-1 overflow-y-auto px-4 pb-6">
          <NavItems />
        </div>
        <div className="relative border-t border-ink-700/50 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-ink-800/40 p-2.5">
            <Avatar name={me?.name ?? '?'} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-white">{me?.name}</div>
              <div className="truncate text-[11px] capitalize text-ink-400">{tr(me?.role)}</div>
            </div>
            <button
              onClick={logout}
              className="rounded-lg p-2 text-ink-300 hover:bg-ink-700 hover:text-white"
              aria-label={t('Sign out')}
            >
              <LogOut className='h-4 w-4 rtl:-scale-x-100' />
            </button>
          </div>
        </div>
      </aside>

      {/* Top bar */}
      <header
        className={cn(
          'sticky top-0 z-20 border-b border-ink-700/40 bg-ink-950/70 backdrop-blur-xl',
          fullBleed && 'hidden',
        )}
      >
        <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:h-16 lg:px-8">
          <button
            className="rounded-lg p-1.5 text-ink-200 lg:hidden"
            onClick={() => setDrawer(true)}
            aria-label={t('Open menu')}
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="lg:hidden">
            <Wordmark />
          </div>
          <button
            onClick={() => setPalette(true)}
            className="ms-auto hidden h-10 w-full max-w-sm items-center gap-3 rounded-xl border border-ink-600/50 bg-ink-900/60 px-3 text-sm text-ink-400 transition hover:border-neon-blue/40 sm:flex lg:ms-0"
          >
            <Search className="h-4 w-4" />
            <span className="flex-1 text-start">{t('Search workflows and pages')}</span>
            <Kbd>⌘K</Kbd>
          </button>
          <div className="ms-auto flex items-center gap-2 sm:gap-3">
            <LangSwitch tone="dark" />
            <LiveIndicator connected={connected} />
            <button
              onClick={() => nav('/dead-letters')}
              className="relative rounded-xl p-2 text-ink-300 transition hover:bg-ink-800 hover:text-white"
              aria-label={t('Dead letters')}
            >
              <Bell className="h-[18px] w-[18px]" />
              {!!dlq && (
                <span className="absolute end-1 top-1 h-2 w-2 rounded-full bg-rose-400 shadow-[0_0_8px_rgb(251_113_133)]" />
              )}
            </button>
            <Button
              variant="primary"
              size="sm"
              className="hidden sm:inline-flex"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => nav('/templates')}
            >{t('New workflow')}</Button>
            <div className="relative lg:hidden">
              <button onClick={() => setMenu((v) => !v)} aria-label={t('Account')}>
                <Avatar name={me?.name ?? '?'} />
              </button>
              <AnimatePresence>
                {menu && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    className="glass absolute end-0 top-11 w-48 rounded-xl p-1.5"
                  >
                    <div className="px-3 py-2 text-xs text-ink-300">{me?.email}</div>
                    <button
                      onClick={logout}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink-100 hover:bg-ink-700/60"
                    >
                      <LogOut className='h-4 w-4 rtl:-scale-x-100' /> {t('Sign out')}</button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </header>

      <main
        className={cn(
          fullBleed
            ? ''
            : 'mx-auto max-w-[1500px] px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8',
        )}
      >
        {children}
      </main>

      {/* Mobile bottom tabs */}
      {!fullBleed && (
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-ink-700/50 bg-ink-950/85 backdrop-blur-xl lg:hidden">
          <div className="grid grid-cols-5">
            {MOBILE_TABS.map((tx) => (
              <NavLink
                key={tx.to}
                to={tx.to}
                end={tx.to === '/'}
                className="relative flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium"
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="tab-glow"
                        className="absolute top-0 h-0.5 w-10 rounded-full bg-gradient-to-r from-neon-cyan to-neon-violet shadow-[0_0_12px_rgb(56_189_248)]"
                      />
                    )}
                    <span className="relative">
                      <tx.icon
                        className={cn('h-5 w-5', isActive ? 'text-neon-sky' : 'text-ink-400')}
                      />
                      {tx.to === '/dead-letters' && !!dlq && (
                        <span className="absolute -end-2 -top-1 rounded-full bg-rose-500 px-1 text-[9px] text-white">
                          {dlq}
                        </span>
                      )}
                    </span>
                    <span className={isActive ? 'text-white' : 'text-ink-400'}>{tr(tx.label)}</span>
                  </>
                )}
              </NavLink>
            ))}
            <button
              onClick={() => setDrawer(true)}
              className="flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium text-ink-400"
            >
              <Menu className="h-5 w-5" />{t('More')}</button>
          </div>
        </nav>
      )}

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawer && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-ink-950/70 backdrop-blur-sm lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawer(false)}
            />
            <motion.aside
              className="fixed inset-y-0 start-0 z-50 flex w-[82%] max-w-xs flex-col border-e border-ink-700/60 bg-gradient-to-b from-ink-900 to-ink-950 lg:hidden"
              initial={{ x: isRtl() ? '100%' : '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: isRtl() ? '100%' : '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            >
              <div className="flex items-center justify-between px-5 py-5">
                <Wordmark />
                <button
                  onClick={() => setDrawer(false)}
                  className="rounded-lg p-1.5 text-ink-300"
                  aria-label={t('Close menu')}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-4 pb-6">
                <NavItems onNavigate={() => setDrawer(false)} />
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <CommandPalette open={palette} setOpen={setPalette} />
    </div>
  );
}

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
