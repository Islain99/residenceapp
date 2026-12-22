// Composants d'interface de base, partagés par toutes les pages.
import {
  Fragment, useEffect, useId, useRef,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';

import i18n from '../i18n';
import { cx } from '../lib/cx';
import { NavIcon } from './NavIcon';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'btn-primary',
  secondary: 'border border-muted/45 bg-surface text-ink hover:border-primary hover:bg-info-soft',
  ghost: 'text-primary hover:bg-info-soft',
  danger: 'bg-danger text-white hover:opacity-90',
};

export function Button({ variant = 'secondary', className, busy, children, disabled, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || busy}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition active:scale-[0.98]',
        // Taille par défaut, sauf si l'appelant en donne une autre
        !/\bmin-h-/.test(className ?? '') && 'min-h-11',
        !/\bpx-/.test(className ?? '') && 'px-5',
        !/\btext-(base|lg)\b/.test(className ?? '') && 'text-sm',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant], className,
      )}
    >
      {busy && <Spinner small />}
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('card', className)}>{children}</div>;
}

type Tone = 'neutral' | 'priority' | 'positive' | 'danger' | 'info';
const TONES: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted',
  priority: 'bg-priority-soft text-priority',
  positive: 'bg-positive-soft text-positive',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-primary',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium', TONES[tone])}>
      {children}
    </span>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return (
    <span
      role="status"
      aria-label={i18n.t('common.loading')}
      className={cx('inline-block animate-spin rounded-full border-2 border-current border-t-transparent', small ? 'size-4' : 'size-6')}
    />
  );
}

export function Loading() {
  return <div className="flex justify-center py-12 text-primary"><Spinner /></div>;
}

export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : i18n.t('common.errorGeneric');
  return <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{message}</p>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="card px-5 py-6 text-muted">{children}</p>;
}

export const control = 'min-h-11 w-full rounded-lg border border-muted/45 bg-surface px-3 py-2 text-base text-ink placeholder:text-muted hover:border-ink/60';

function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function TextField({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return <Field label={label} hint={hint} id={id}><input id={id} className={control} {...props} /></Field>;
}

export function TextArea({ label, hint, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  return <Field label={label} hint={hint} id={id}><textarea id={id} rows={4} className={control} {...props} /></Field>;
}

export function SelectField({ label, hint, children, ...props }:
  SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string }) {
  const id = useId();
  return <Field label={label} hint={hint} id={id}><select id={id} className={control} {...props}>{children}</select></Field>;
}

export function Checkbox({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input type="checkbox" className="size-5 accent-primary" {...props} />
      {label}
    </label>
  );
}

// Bouton-filtre activable (« Prioritaires », « Non lues »…)
export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-medium transition-colors',
        active ? 'border-primary bg-info-soft text-primary' : 'border-muted/45 bg-surface text-ink hover:border-ink/60',
      )}
    >
      {children}
    </button>
  );
}

// Choix unique parmi quelques vues : des Chip réunis en un seul bloc (index.css)
export function Segmented({ label, children }: { label: string; children: ReactNode }) {
  return <div role="group" aria-label={label} className="segmented">{children}</div>;
}

// Champ de recherche avec sa loupe
export function SearchField({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={cx('relative', className)}>
      <NavIcon name="chercher" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" />
      <input type="search" {...props} className={cx(control, 'rounded-full pl-11')} />
    </div>
  );
}

// Fenêtre modale (élément <dialog> natif : focus, Échap et accessibilité gérés)
export function Dialog({ open, onClose, title, children }:
  { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[min(40rem,calc(100vw-1rem))] rounded-2xl bg-surface p-0 text-ink shadow-2xl"
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex items-center justify-between border-b border-line px-6 py-3">
            <h2 className="text-xl font-bold">{title}</h2>
            <button type="button" onClick={onClose} aria-label={i18n.t('common.close')} className="-mr-2 flex size-11 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"><NavIcon name="fermer" /></button>
          </div>
          <div className="overflow-y-auto px-6 py-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

// Titre de page : les mots montent l'un après l'autre à l'arrivée sur la page
export function PageTitle({ children }: { children: string }) {
  return (
    <h1 className="text-3xl font-bold tracking-[-0.03em] md:text-[2.5rem] md:leading-tight">
      {children.split(' ').map((word, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="title-word"><span style={{ animationDelay: `${i * 60}ms` }}>{word}</span></span>
        </Fragment>
      ))}
    </h1>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div>
        <PageTitle>{title}</PageTitle>
        {subtitle && <p className="mt-1.5 max-w-prose text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
