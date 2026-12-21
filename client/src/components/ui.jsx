import React from 'react';
import { initials } from '../utils/formatters';

export function Wordmark({ dark = false, className = '' }) {
  return (
    <span
      className={`font-display font-extrabold tracking-tight leading-none ${className}`}
    >
      Hadir
      <span
        className={
          dark
            ? 'text-accent'
            : 'bg-foreground text-accent px-1.5 ml-0.5 rounded-sm'
        }
      >
        In
      </span>
    </span>
  );
}

export function PageHead({ kicker, title, action, kickerClassName = '' }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6 sm:mb-8">
      <div className="min-w-0">
        {kicker && (
          <p
            className={`font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground break-words ${kickerClassName}`}
          >
            {kicker}
          </p>
        )}
        <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-tight sm:leading-none mt-1 break-words">
          {title}
        </h1>
      </div>
      {action && <div className="shrink-0 max-w-full">{action}</div>}
    </div>
  );
}

export function Panel({
  title,
  kicker,
  action,
  children,
  className = '',
  bodyClassName = 'p-5',
  tone = 'card',
}) {
  const bg =
    tone === 'accent'
      ? 'bg-accent'
      : tone === 'dark'
        ? 'bg-foreground text-background'
        : 'bg-card';
  return (
    <section
      className={`border-2 border-foreground rounded-md ${bg} ${className}`}
    >
      {(title || action) && (
        <header
          className={`flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b-2 ${
            tone === 'dark' ? 'border-background/30' : 'border-foreground'
          }`}
        >
          <div className="min-w-0">
            {kicker && (
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] opacity-60 break-words">
                {kicker}
              </p>
            )}
            {title && (
              <h2 className="font-display text-lg sm:text-xl font-extrabold leading-tight break-words">
                {title}
              </h2>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = 'card' }) {
  const cls = {
    card: 'bg-card',
    accent: 'bg-accent',
    dark: 'bg-foreground text-background',
    alert: 'bg-destructive text-destructive-foreground',
  }[tone];
  return (
    <div className={`border-2 border-foreground rounded-md p-4 min-w-0 ${cls}`}>
      <p className="font-display text-3xl sm:text-4xl font-extrabold tabular-nums leading-none break-words">
        {value}
      </p>
      <p className="font-mono text-[11px] uppercase tracking-widest mt-2 break-words">
        {label}
      </p>
      {hint && <p className="text-xs opacity-70 mt-1 break-words">{hint}</p>}
    </div>
  );
}

const pillTone = {
  ok: 'bg-accent text-accent-foreground border-foreground',
  warn: 'bg-destructive text-destructive-foreground border-foreground',
  mute: 'bg-secondary text-secondary-foreground border-foreground/40',
  dark: 'bg-foreground text-background border-foreground',
};

export function Pill({ tone = 'mute', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider px-2 py-0.5 rounded-sm border whitespace-nowrap ${pillTone[tone]}`}
    >
      {children}
    </span>
  );
}

export function Btn({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...p
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-display font-bold rounded-md border-2 border-foreground transition-all disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer';
  const sz = size === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-5 py-3';
  const v = {
    primary:
      'bg-foreground text-accent shadow-[4px_4px_0_0_#c9f23c] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_0_#c9f23c]',
    accent:
      'bg-accent text-accent-foreground hover:bg-foreground hover:text-accent',
    ghost: 'bg-card hover:bg-secondary',
    danger:
      'bg-card text-destructive border-destructive hover:bg-destructive hover:text-destructive-foreground',
  }[variant];
  return (
    <button type={type} {...p} className={`${base} ${sz} ${v} ${className}`} />
  );
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        {label}
      </span>
      <div className="mt-1.5 border-2 border-foreground rounded-md bg-card px-4 py-2.5 focus-within:shadow-[4px_4px_0_0_#c9f23c] focus-within:-translate-y-px transition-all">
        {children}
      </div>
      {hint && (
        <span className="block text-xs text-muted-foreground mt-1.5">
          {hint}
        </span>
      )}
    </label>
  );
}

export function Avatar({ name, size = 40 }) {
  return (
    <div
      className="rounded-full bg-accent text-accent-foreground border-2 border-foreground grid place-items-center font-display font-extrabold shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </div>
  );
}

export function Empty({ icon, title, text }) {
  return (
    <div
      role="status"
      className="border-2 border-dashed border-foreground/40 rounded-md p-6 sm:p-8 text-center"
    >
      {icon && (
        <div className="mx-auto w-fit text-muted-foreground">{icon}</div>
      )}
      <p className="font-display font-bold text-lg sm:text-xl mt-3">{title}</p>
      {text && (
        <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
          {text}
        </p>
      )}
    </div>
  );
}

export function LoadingState({
  title = 'Memuat data...',
  text = 'Menyinkronkan data terbaru dari server.',
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="border-2 border-foreground rounded-md bg-card p-6 sm:p-8 text-center space-y-3"
    >
      <div className="mx-auto w-8 h-8 rounded-full border-3 border-foreground/20 border-t-foreground animate-spin" />
      <p className="font-display font-bold text-lg">{title}</p>
      {text && <p className="text-sm text-muted-foreground max-w-md mx-auto">{text}</p>}
    </div>
  );
}

export function ErrorState({
  title = 'Data tidak dapat dimuat',
  text = 'Periksa koneksi internet Anda atau coba muat ulang halaman.',
  action,
}) {
  return (
    <div
      role="alert"
      className="border-2 border-destructive rounded-md bg-destructive/10 text-foreground p-6 sm:p-8 text-center space-y-3"
    >
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-destructive font-bold">
        Gangguan Status
      </p>
      <p className="font-display font-bold text-lg sm:text-xl">{title}</p>
      {text && <p className="text-sm text-muted-foreground max-w-md mx-auto">{text}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function Meter({ value, tone = 'dark' }) {
  return (
    <div
      className="h-2 bg-secondary border border-foreground/40 rounded-full overflow-hidden"
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full ${tone === 'dark' ? 'bg-foreground' : 'bg-accent'}`}
        style={{ width: `${Math.min(100, value)}%` }}
      />
    </div>
  );
}

export function TableWrap({ children, min = 640 }) {
  return (
    <div className="border-2 border-foreground rounded-md bg-card overflow-x-auto no-scrollbar">
      <table className="w-full text-sm" style={{ minWidth: min }}>
        {children}
      </table>
    </div>
  );
}
