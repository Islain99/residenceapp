// Demander une démonstration : formulaire validé dans le navigateur.
//   * Envoi réel seulement si VITE_DEMO_ENDPOINT est réglé (POST JSON).
//   * Sinon, rien n'est transmis et la page le dit, avec l'option d'envoyer
//     la demande par courriel (VITE_CONTACT_EMAIL) si une adresse est réglée.
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Container } from '../components/Blocks';
import DepotOrderButton from '@/components/ui/depot-order-button';
import { Icon } from '../components/Icon';
import { fill, useLang, useMessages } from '../i18n';
import { cx } from '../lib/cx';
import { CONTACT_EMAIL, DEMO_ENDPOINT, LOGIN_URL } from '../lib/config';

type Field = 'name' | 'email' | 'residence' | 'role' | 'type' | 'phone' | 'message' | 'consent';
type Values = Record<Exclude<Field, 'consent'>, string> & { consent: boolean; website: string };
type Errors = Partial<Record<Field, string>>;
type Status = 'idle' | 'sending' | 'sent' | 'failed' | 'offline';

const EMPTY: Values = { name: '', email: '', residence: '', role: '', type: '', phone: '', message: '', consent: false, website: '' };
const ORDER: Field[] = ['name', 'email', 'residence', 'role', 'type', 'phone', 'consent'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ContactPage() {
  const m = useMessages();
  const c = m.contact;
  return (
    <section className="bg-paper pb-24 pt-[calc(var(--header-h)+3.5rem)] sm:pt-[calc(var(--header-h)+5rem)]">
      <Container className="grid gap-14 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <h1 className="display page-in text-[clamp(2.4rem,4.6vw,4rem)] text-navy">{c.title}</h1>
          <p className="lede page-in mt-6 text-stone [animation-delay:90ms]">{c.intro}</p>

          <div className="page-in mt-12 [animation-delay:160ms]">
            <h2 className="heading text-[1.5rem] text-navy">{c.next.title}</h2>
            <ol className="mt-6 space-y-6">
              {c.next.steps.map((step, i) => (
                <li key={step.title} className="relative grid grid-cols-[2.5rem_1fr] gap-4">
                  {i < c.next.steps.length - 1 && <span aria-hidden="true" className="absolute bottom-[-1.5rem] left-5 top-11 w-px bg-line" />}
                  <span className="flex size-10 items-center justify-center rounded-full bg-navy font-display font-bold text-white">{i + 1}</span>
                  <div>
                    <h3 className="font-semibold text-ink">{step.title}</h3>
                    <p className="mt-1 text-stone">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="page-in mt-12 rounded-2xl border border-line p-5 [animation-delay:220ms]">
            <h2 className="font-semibold text-ink">{c.account.title}</h2>
            <p className="mt-1 text-[0.95rem] text-stone">{c.account.body}</p>
            <a href={LOGIN_URL} className="link mt-3 inline-block font-semibold text-teal-ink">{m.common.cta.account}</a>
          </div>
        </div>

        <div id="formulaire" className="page-in scroll-mt-28 lg:col-span-7 [animation-delay:120ms]">
          <DemoForm />
        </div>
      </Container>
    </section>
  );
}

function DemoForm() {
  const m = useMessages();
  const f = m.contact.form;
  const lang = useLang();
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [status, setStatus] = useState<Status>('idle');
  const [showSummary, setShowSummary] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const validate = (v: Values): Errors => {
    const e: Errors = {};
    if (v.name.trim().length < 2) e.name = f.errors.name;
    if (!EMAIL.test(v.email.trim())) e.email = f.errors.email;
    if (!v.residence.trim()) e.residence = f.errors.residence;
    if (!v.role.trim()) e.role = f.errors.role;
    if (!v.type) e.type = f.errors.type;
    const digits = v.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (v.phone.trim() && digits.length !== 10) e.phone = f.errors.phone;
    if (!v.consent) e.consent = f.errors.consent;
    return e;
  };

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    const next = { ...values, [key]: value };
    setValues(next);
    if (touched[key as Field] || showSummary) setErrors(validate(next));
  };
  const blur = (key: Field) => {
    setTouched((t) => ({ ...t, [key]: true }));
    setErrors(validate(values));
  };

  const focusResult = () => requestAnimationFrame(() => resultRef.current?.focus());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = validate(values);
    setErrors(found);
    setTouched(Object.fromEntries(ORDER.map((k) => [k, true])));
    if (Object.keys(found).length) {
      setShowSummary(true);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setShowSummary(false);
    if (values.website) { setStatus('sent'); focusResult(); return; }   // robot : on ne transmet rien
    if (!DEMO_ENDPOINT) { setStatus('offline'); focusResult(); return; }
    setStatus('sending');
    try {
      const { website: _ignored, ...payload } = values;
      void _ignored;
      const res = await fetch(DEMO_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...payload, lang, source: 'havria-site' }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setStatus('sent');
      focusResult();
    } catch {
      setStatus('failed');
      focusResult();
    }
  };

  // Bouton camion : il ne part que si la demande est valide ET qu'un service
  // d'envoi est réglé. Sinon rien ne roule : on ne fait pas semblant d'envoyer.
  const pending = useRef<Promise<boolean> | null>(null);
  // Après un échec, le bouton revient à son état de départ pour réessayer
  const [attempt, setAttempt] = useState(0);
  const press = (): boolean => {
    const found = validate(values);
    setErrors(found);
    setTouched(Object.fromEntries(ORDER.map((k) => [k, true])));
    if (Object.keys(found).length) {
      setShowSummary(true);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return false;
    }
    setShowSummary(false);
    if (values.website) { setStatus('sent'); focusResult(); return false; }
    if (!DEMO_ENDPOINT) { setStatus('offline'); focusResult(); return false; }
    const { website: _ignored, ...payload } = values;
    void _ignored;
    pending.current = fetch(DEMO_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...payload, lang, source: 'havria-site' }),
    }).then((res) => res.ok, () => false);
    return true;
  };
  const finish = async () => {
    const ok = await (pending.current ?? Promise.resolve(false));
    if (!ok) setAttempt((a) => a + 1);
    setStatus(ok ? 'sent' : 'failed');
    focusResult();
  };

  const reset = () => { setValues(EMPTY); setErrors({}); setTouched({}); setStatus('idle'); };

  if (status === 'sent') {
    return (
      <Panel ref={resultRef} tone="success" title={f.success.title}>
        <p>{fill(f.success.body, { name: values.name.trim().split(' ')[0] ?? '', email: values.email.trim() })}</p>
        <button type="button" onClick={reset} className="btn btn-ghost mt-7 text-navy">{f.success.again}</button>
      </Panel>
    );
  }
  if (status === 'offline') {
    const body = [
      `${f.name} : ${values.name}`, `${f.email} : ${values.email}`, `${f.residence} : ${values.residence}`,
      `${f.role} : ${values.role}`, `${f.type} : ${f.types[values.type as keyof typeof f.types] ?? ''}`,
      values.phone && `${f.phone} : ${values.phone}`, values.message && `\n${values.message}`,
    ].filter(Boolean).join('\n');
    const mailto = CONTACT_EMAIL
      ? `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(f.offline.mailSubject)}&body=${encodeURIComponent(body)}`
      : null;
    return (
      <Panel ref={resultRef} tone="info" title={f.offline.title}>
        <p>{f.offline.body}</p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          {mailto && <a href={mailto} className="btn btn-navy">{f.offline.mail}</a>}
          <button type="button" onClick={() => setStatus('idle')} className="btn btn-ghost text-navy">{f.offline.edit}</button>
        </div>
      </Panel>
    );
  }

  const errorList = ORDER.filter((k) => errors[k]);

  return (
    <form noValidate onSubmit={submit} aria-labelledby="form-title"
      className="rounded-[1.75rem] bg-white p-6 shadow-[0_30px_70px_-40px_rgb(0_26_56/0.45),0_0_0_1px_var(--color-line)] sm:p-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="form-title" className="heading text-[1.75rem] text-navy">{f.title}</h2>
        <p className="text-[0.9rem] text-stone"><span aria-hidden="true" className="text-lamp">*</span> {f.required}</p>
      </div>

      {showSummary && errorList.length > 0 && (
        <div ref={summaryRef} tabIndex={-1} role="alert"
          className="mt-6 rounded-2xl bg-[#fdecec] p-4 text-[0.95rem] text-[#8f1d1d] outline-none ring-1 ring-[#f3c4c4]">
          <p className="font-semibold">{f.errors.summary}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {errorList.map((k) => (
              <li key={k}><a href={`#f-${k}`} className="link">{errors[k]}</a></li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-8 grid gap-x-5 gap-y-6 sm:grid-cols-2">
        <TextField id="name" label={f.name} required autoComplete="name" value={values.name}
          error={touched.name ? errors.name : undefined} onChange={(v) => set('name', v)} onBlur={() => blur('name')} />
        <TextField id="email" label={f.email} required type="email" autoComplete="email" inputMode="email" hint={f.emailHint}
          value={values.email} error={touched.email ? errors.email : undefined} onChange={(v) => set('email', v)} onBlur={() => blur('email')} />
        <TextField id="residence" label={f.residence} required autoComplete="organization" value={values.residence}
          error={touched.residence ? errors.residence : undefined} onChange={(v) => set('residence', v)} onBlur={() => blur('residence')} />
        <TextField id="role" label={f.role} required autoComplete="organization-title" placeholder={f.rolePlaceholder} value={values.role}
          error={touched.role ? errors.role : undefined} onChange={(v) => set('role', v)} onBlur={() => blur('role')} />

        <FieldShell id="type" label={f.type} required error={touched.type ? errors.type : undefined}>
          {(describedBy) => (
            <div className="relative">
              <select id="f-type" value={values.type} required aria-invalid={!!(touched.type && errors.type)} aria-describedby={describedBy}
                onChange={(e) => set('type', e.target.value)} onBlur={() => blur('type')}
                className={cx(inputClass(!!(touched.type && errors.type)), 'appearance-none pr-10', !values.type && 'text-stone')}>
                <option value="" disabled>{f.typePlaceholder}</option>
                {(Object.keys(f.types) as (keyof typeof f.types)[]).map((k) => <option key={k} value={k}>{f.types[k]}</option>)}
              </select>
              <Icon name="chevron" className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 rotate-90 text-stone" />
            </div>
          )}
        </FieldShell>
        <TextField id="phone" label={f.phone} type="tel" autoComplete="tel" inputMode="tel" hint={f.phoneHint} value={values.phone}
          error={touched.phone ? errors.phone : undefined} onChange={(v) => set('phone', v)} onBlur={() => blur('phone')} />

        <FieldShell id="message" label={f.message} hint={f.messageHint} className="sm:col-span-2">
          {(describedBy) => (
            <textarea id="f-message" rows={5} value={values.message} aria-describedby={describedBy}
              onChange={(e) => set('message', e.target.value)} className={cx(inputClass(false), 'min-h-32 resize-y py-3')} />
          )}
        </FieldShell>

        {/* Champ invisible : rempli seulement par les robots */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor="f-website">Website</label>
          <input id="f-website" tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set('website', e.target.value)} />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="f-consent" className="flex cursor-pointer items-start gap-3 text-[0.95rem] text-ink">
            <input id="f-consent" type="checkbox" checked={values.consent} aria-invalid={!!(touched.consent && errors.consent)}
              aria-describedby={touched.consent && errors.consent ? 'f-consent-error' : undefined}
              onChange={(e) => set('consent', e.target.checked)} onBlur={() => blur('consent')}
              className="mt-0.5 size-5 shrink-0 accent-[var(--color-teal-ink)]" />
            <span>{f.consent} <span aria-hidden="true" className="text-lamp">*</span></span>
          </label>
          {touched.consent && errors.consent && <ErrorText id="f-consent-error">{errors.consent}</ErrorText>}
        </div>
      </div>

      {status === 'failed' && (
        <div ref={resultRef} tabIndex={-1} role="alert" className="mt-6 rounded-2xl bg-[#fdecec] p-4 text-[0.95rem] text-[#8f1d1d] outline-none">
          {f.failure}
        </div>
      )}

      {/* Le camion emporte la demande pendant qu'elle part vers le service d'envoi */}
      <div className="mt-8">
        <DepotOrderButton
          key={attempt}
          label={f.submit}
          doneLabel={f.sent}
          doneMessage={f.success.title}
          busyLabel={f.sendingLong}
          mark="HAVRIA"
          onOrder={press}
          onDone={() => void finish()}
        />
      </div>
    </form>
  );
}

const inputClass = (invalid: boolean) => cx(
  'block min-h-12 w-full rounded-xl border bg-white px-4 text-[1rem] text-ink transition-[border-color,box-shadow] duration-200 placeholder:text-stone/70',
  'focus:outline-none focus:ring-4',
  invalid ? 'border-[#c43c3c] focus:border-[#c43c3c] focus:ring-[#c43c3c]/15' : 'border-line hover:border-stone/50 focus:border-teal focus:ring-teal/20',
);

function ErrorText({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-2 flex items-start gap-1.5 text-[0.9rem] text-[#a12626]">
      <Icon name="incidents" className="mt-0.5 size-4 shrink-0" />{children}
    </p>
  );
}

function FieldShell({ id, label, required, hint, error, className, children }: {
  id: string; label: string; required?: boolean; hint?: string; error?: string; className?: string;
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const m = useMessages().contact.form;
  const hintId = hint ? `f-${id}-hint` : undefined;
  const errorId = error ? `f-${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={className}>
      <label htmlFor={`f-${id}`} className="mb-2 block text-[0.95rem] font-semibold text-ink">
        {label}
        {required && <><span aria-hidden="true" className="ml-0.5 text-lamp">*</span><span className="sr-only"> ({m.requiredMark})</span></>}
      </label>
      {children(describedBy)}
      {hint && !error && <p id={hintId} className="mt-2 text-[0.875rem] text-stone">{hint}</p>}
      {error && <ErrorText id={errorId!}>{error}</ErrorText>}
    </div>
  );
}

function TextField({ id, label, value, onChange, onBlur, error, hint, required, type = 'text', autoComplete, inputMode, placeholder }: {
  id: string; label: string; value: string; onChange: (v: string) => void; onBlur: () => void; error?: string; hint?: string;
  required?: boolean; type?: string; autoComplete?: string; inputMode?: 'email' | 'tel' | 'text'; placeholder?: string;
}) {
  return (
    <FieldShell id={id} label={label} required={required} hint={hint} error={error}>
      {(describedBy) => (
        <input id={`f-${id}`} type={type} value={value} required={required} autoComplete={autoComplete} inputMode={inputMode}
          placeholder={placeholder} aria-invalid={!!error} aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)} onBlur={onBlur} className={inputClass(!!error)} />
      )}
    </FieldShell>
  );
}

function Panel({ ref, tone, title, children }: { ref: React.Ref<HTMLDivElement>; tone: 'success' | 'info'; title: string; children: ReactNode }) {
  return (
    <div ref={ref} tabIndex={-1} role="status"
      className="screen-swap rounded-[1.75rem] bg-white p-8 shadow-[0_30px_70px_-40px_rgb(0_26_56/0.45),0_0_0_1px_var(--color-line)] outline-none sm:p-12">
      <span className={cx('flex size-14 items-center justify-center rounded-2xl', tone === 'success' ? 'bg-teal text-navy-deep' : 'bg-lamp-wash text-[#a14f00]')}>
        <Icon name={tone === 'success' ? 'check' : 'aide'} className="size-7" strokeWidth={2.2} />
      </span>
      <h2 className="heading mt-6 text-[2rem] text-navy">{title}</h2>
      <div className="lede mt-4 max-w-xl text-stone">{children}</div>
    </div>
  );
}
