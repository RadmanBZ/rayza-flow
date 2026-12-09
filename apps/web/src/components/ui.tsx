import { motion, type HTMLMotionProps } from 'motion/react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { ICONS } from './icons';
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';

export function Icon({ name, className }: { name: string; className?: string }) {
  const C = ICONS[name] ?? ICONS.Box!;
  return <C className={className} />;
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: 'sm' | 'md' | 'lg' | 'icon';
    loading?: boolean;
    icon?: ReactNode;
  }
>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-sky/60 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]',
        size === 'sm' && 'h-8 px-3 text-xs',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-6 text-sm',
        size === 'icon' && 'h-9 w-9 text-sm',
        variant === 'primary' &&
          'bg-gradient-to-r from-neon-cyan via-neon-blue to-neon-violet text-white shadow-[0_8px_30px_-8px_rgb(59_130_246/0.8)] hover:shadow-[0_10px_40px_-6px_rgb(59_130_246/0.95)] hover:brightness-110',
        variant === 'secondary' &&
          'border border-ink-600/60 bg-ink-800/70 text-ink-100 hover:border-neon-blue/50 hover:bg-ink-700/70',
        variant === 'outline' &&
          'border border-neon-blue/40 bg-neon-blue/5 text-neon-sky hover:bg-neon-blue/15',
        variant === 'ghost' && 'text-ink-200 hover:bg-ink-700/50 hover:text-white',
        variant === 'danger' &&
          'border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function Card({
  className,
  children,
  glow,
  ...rest
}: HTMLMotionProps<'div'> & { glow?: boolean }) {
  return (
    <motion.div className={cn('glass rounded-2xl', glow && 'glow-border', className)} {...rest}>
      {children}
    </motion.div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  icon,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-neon-blue/10 text-neon-sky ring-1 ring-neon-blue/25">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-white">{title}</h3>
          {subtitle && <p className="truncate text-xs text-ink-300">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string; dot: string; icon: string }> = {
  succeeded: {
    label: 'Succeeded',
    cls: 'text-emerald-300 bg-emerald-400/10 ring-emerald-400/25',
    dot: 'bg-emerald-400',
    icon: 'CheckCircle2',
  },
  failed: {
    label: 'Failed',
    cls: 'text-rose-300 bg-rose-500/10 ring-rose-500/30',
    dot: 'bg-rose-400',
    icon: 'XCircle',
  },
  running: {
    label: 'Running',
    cls: 'text-neon-cyan bg-neon-cyan/10 ring-neon-cyan/30',
    dot: 'bg-neon-cyan animate-pulse-ring',
    icon: 'Loader2',
  },
  queued: {
    label: 'Queued',
    cls: 'text-ink-200 bg-ink-600/30 ring-ink-500/40',
    dot: 'bg-ink-300',
    icon: 'Clock',
  },
  waiting: {
    label: 'Waiting',
    cls: 'text-amber-300 bg-amber-400/10 ring-amber-400/25',
    dot: 'bg-amber-400',
    icon: 'Hourglass',
  },
  retrying: {
    label: 'Retrying',
    cls: 'text-amber-300 bg-amber-400/10 ring-amber-400/25',
    dot: 'bg-amber-400 animate-pulse',
    icon: 'RotateCw',
  },
  cancelled: {
    label: 'Cancelled',
    cls: 'text-ink-300 bg-ink-600/30 ring-ink-500/40',
    dot: 'bg-ink-400',
    icon: 'Ban',
  },
  skipped: {
    label: 'Skipped',
    cls: 'text-ink-400 bg-ink-700/30 ring-ink-600/40',
    dot: 'bg-ink-500',
    icon: 'CircleSlash',
  },
  pending: {
    label: 'Pending',
    cls: 'text-ink-300 bg-ink-700/30 ring-ink-600/40',
    dot: 'bg-ink-400',
    icon: 'Circle',
  },
  active: {
    label: 'Active',
    cls: 'text-emerald-300 bg-emerald-400/10 ring-emerald-400/25',
    dot: 'bg-emerald-400 animate-pulse-ring',
    icon: 'Zap',
  },
  paused: {
    label: 'Paused',
    cls: 'text-amber-300 bg-amber-400/10 ring-amber-400/25',
    dot: 'bg-amber-400',
    icon: 'Pause',
  },
  draft: {
    label: 'Draft',
    cls: 'text-ink-200 bg-ink-600/30 ring-ink-500/40',
    dot: 'bg-ink-300',
    icon: 'PencilLine',
  },
  open: {
    label: 'Open',
    cls: 'text-rose-300 bg-rose-500/10 ring-rose-500/30',
    dot: 'bg-rose-400',
    icon: 'Inbox',
  },
  replayed: {
    label: 'Replayed',
    cls: 'text-neon-sky bg-neon-sky/10 ring-neon-sky/25',
    dot: 'bg-neon-sky',
    icon: 'RotateCcw',
  },
  discarded: {
    label: 'Discarded',
    cls: 'text-ink-300 bg-ink-600/30 ring-ink-500/40',
    dot: 'bg-ink-400',
    icon: 'Trash2',
  },
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const s = STATUS[status] ?? STATUS.pending!;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset',
        s.cls,
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', s.dot)} />
      {tr(s.label)}
    </span>
  );
}

export function StatusDot({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-block h-2 w-2 rounded-full',
        (STATUS[status] ?? STATUS.pending!).dot,
        className,
      )}
    />
  );
}

export function Badge({
  children,
  className,
  tone = 'default',
}: {
  children: ReactNode;
  className?: string;
  tone?: 'default' | 'blue' | 'violet' | 'cyan';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset',
        tone === 'default' && 'bg-ink-700/50 text-ink-200 ring-ink-600/50',
        tone === 'blue' && 'bg-neon-blue/10 text-blue-300 ring-neon-blue/30',
        tone === 'violet' && 'bg-neon-violet/10 text-violet-300 ring-neon-violet/30',
        tone === 'cyan' && 'bg-neon-cyan/10 text-cyan-300 ring-neon-cyan/30',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} />;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
    >
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-neon-sky/80">
            {eyebrow}
          </div>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-ink-300">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </motion.div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: string;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="relative mb-4">
        <div className="absolute inset-0 rounded-2xl bg-neon-blue/30 blur-xl" />
        <div className="relative grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-ink-700 to-ink-850 ring-1 ring-neon-blue/30">
          <Icon name={icon} className="h-6 w-6 text-neon-sky" />
        </div>
      </div>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-sm text-ink-300">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          'h-10 w-full rounded-xl border border-ink-600/60 bg-ink-900/70 px-3 text-sm text-white placeholder:text-ink-400 transition focus:border-neon-sky/60 focus:outline-none focus:ring-2 focus:ring-neon-sky/20',
          className,
        )}
        {...rest}
      />
    );
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        'w-full rounded-xl border border-ink-600/60 bg-ink-900/70 px-3 py-2 font-mono text-[12.5px] leading-relaxed text-white placeholder:text-ink-400 transition focus:border-neon-sky/60 focus:outline-none focus:ring-2 focus:ring-neon-sky/20',
        className,
      )}
      {...rest}
    />
  );
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        className={cn(
          'h-10 w-full appearance-none rounded-xl border border-ink-600/60 bg-ink-900/70 ps-3 pe-9 text-sm text-white transition focus:border-neon-sky/60 focus:outline-none focus:ring-2 focus:ring-neon-sky/20',
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6 w-11 shrink-0 rounded-full transition',
        checked
          ? 'bg-gradient-to-r from-neon-cyan to-neon-blue shadow-[0_0_16px_rgb(56_189_248/0.6)]'
          : 'bg-ink-600',
      )}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 500, damping: 30 }}
        className={cn(
          'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow',
          checked ? 'start-[22px]' : 'start-0.5',
        )}
      />
    </button>
  );
}

export function Field({
  label,
  help,
  children,
  error,
}: {
  label: string;
  help?: string;
  children: ReactNode;
  error?: string | null;
}) {
  return (
    <label className="block">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-medium text-ink-200">{label}</span>
      </div>
      {children}
      {error ? (
        <p className="mt-1 text-[11px] text-rose-300">{error}</p>
      ) : help ? (
        <p className="mt-1 text-[11px] text-ink-400">{help}</p>
      ) : null}
    </label>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: ReactNode; count?: number }[];
  className?: string;
}) {
  return (
    <div
      className={cn('inline-flex rounded-xl border border-ink-600/50 bg-ink-900/60 p-1', className)}
    >
      {items.map((it) => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            'relative rounded-lg px-3 py-1.5 text-xs font-medium transition',
            value === it.value ? 'text-white' : 'text-ink-300 hover:text-ink-100',
          )}
        >
          {value === it.value && (
            <motion.span
              layoutId={`tab-${items.map((i) => i.value).join('')}`}
              className="absolute inset-0 rounded-lg bg-gradient-to-r from-neon-blue/30 to-neon-violet/25 ring-1 ring-neon-blue/40"
              transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            />
          )}
          <span className="relative flex items-center gap-1.5">
            {tr(it.label)}
            {it.count !== undefined && (
              <span className="rounded-md bg-ink-700/80 px-1.5 text-[10px] text-ink-200">
                {it.count}
              </span>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Colourised JSON with collapsible depth limit. */
export function JsonView({
  value,
  className,
  maxHeight = 320,
}: {
  value: unknown;
  className?: string;
  maxHeight?: number;
}) {
  const text = JSON.stringify(value ?? null, null, 2) ?? 'null';
  const html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
      (m) => {
        let cls = 'text-amber-200';
        if (m.startsWith('"')) cls = m.endsWith(':') ? 'text-sky-300' : 'text-emerald-200';
        else if (/true|false/.test(m)) cls = 'text-violet-300';
        else if (m === 'null') cls = 'text-ink-400';
        return `<span class="${cls}">${m}</span>`;
      },
    );
  return (
    <pre
      className={cn(
        'overflow-auto rounded-xl border border-ink-700/60 bg-ink-950/70 p-3 font-mono text-[11.5px] leading-relaxed text-ink-200',
        className,
      )}
      style={{ maxHeight }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div
      className={cn(
        'grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-neon-cyan via-neon-blue to-neon-violet text-[11px] font-semibold text-white ring-2 ring-ink-900',
        className,
      )}
    >
      {initials}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-ink-600/70 bg-ink-800/80 px-1.5 py-0.5 font-mono text-[10px] text-ink-200">
      {children}
    </kbd>
  );
}

export const fadeUp = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
};

export function stagger(i: number, base = 0.04) {
  return { duration: 0.4, delay: i * base, ease: [0.22, 1, 0.36, 1] as const };
}
