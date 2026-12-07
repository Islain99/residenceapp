// Écrans de Havria reproduits pour le site (contenu dans i18n/*/mock.ts).
// Fidèles à l'application : mêmes intitulés, même ordre, mêmes règles
// (consignes prioritaires d'abord, alertes seulement pour les préposés…).
import { useMessages } from '../../i18n';
import { asset } from '../../lib/asset';
import { cx } from '../../lib/cx';
import { Icon } from '../Icon';
import { Card, FakeButton, Initials, Pill } from './AppFrame';

export type Shift = 'day' | 'evening' | 'night';
export type Role = 'prepose' | 'nurse' | 'manager';

// Relève : ce qui s'est passé depuis la dernière relève, pour le quart choisi
export function HandoverScreen({ shift }: { shift: Shift }) {
  const m = useMessages().mock;
  const h = m.handover;
  const data = h.byShift[shift];
  return (
    <div className="grid gap-3 p-4 md:grid-cols-[1.45fr_1fr] md:p-5">
      <div className="min-w-0 space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-[19px] font-bold leading-tight text-ink [font-stretch:88%]">{h.title}</p>
            <p className="text-[12px] text-stone">{h.since}</p>
          </div>
          <Pill tone="teal">{data.unread} {h.unread}</Pill>
        </div>

        <div className="rounded-xl border-l-4 border-lamp bg-[#fff6ea] p-3.5 ring-1 ring-[#f6dcb8]">
          <div className="flex items-center justify-between gap-2">
            <Pill tone="priority"><Icon name="bell" className="size-3" strokeWidth={2.2} />{h.priority}</Pill>
            <span className="truncate text-[11px] text-[#8a5a1f]">{data.priority.by}</span>
          </div>
          <p className="mt-2 text-[12px] font-semibold text-ink">{data.priority.resident}</p>
          <p className="mt-0.5 text-ink/85">{data.priority.text}</p>
          <FakeButton variant="priority" className="mt-3"><Icon name="check" className="size-3.5" strokeWidth={2.4} />{h.readPriority}</FakeButton>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-stone">{h.notes}</p>
          {data.notes.map((n) => (
            <Card key={n.resident + n.time} className="flex gap-3 p-3">
              <Initials name={n.resident} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-semibold">{n.resident}</p>
                  <span className="shrink-0 text-[11px] text-stone">{n.time}</span>
                </div>
                <Pill className="mt-1">{n.category}</Pill>
                <p className="mt-1.5 text-ink/80">{n.text}</p>
              </div>
            </Card>
          ))}
        </div>
      </div>

      <div className="hidden min-w-0 space-y-3 md:block">
        <Card>
          <p className="mb-2 text-[11px] font-semibold text-stone">{h.followUps}</p>
          <ul className="space-y-2.5">
            {data.followUps.map((f) => (
              <li key={f.text} className="flex gap-2">
                <span className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-[#c4d0d6]" />
                <div className="min-w-0">
                  <p className="leading-snug">{f.text}</p>
                  <p className="mt-1 flex items-center gap-2 text-[11px] text-stone">{f.who}<span className="font-semibold text-teal-ink">{h.take}</span></p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <p className="mb-2 text-[11px] font-semibold text-stone">{h.agenda}</p>
          <ul className="space-y-2.5">
            {data.agenda.map((a) => (
              <li key={a.text} className="flex items-start gap-2.5">
                <span className="w-14 shrink-0 font-semibold tabular-nums text-navy">{a.time}</span>
                <div className="min-w-0">
                  <p className="leading-snug">{a.text}</p>
                  <Pill tone="neutral" className="mt-1">{a.tag}</Pill>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <FakeButton className="w-full py-2.5"><Icon name="check" className="size-3.5" strokeWidth={2.4} />{h.ack}</FakeButton>
      </div>
    </div>
  );
}

// Notification sur téléphone : jamais de nom ni de contenu
export function PushCard({ className }: { className?: string }) {
  const p = useMessages().mock.push;
  return (
    <div className={cx('screen flex w-[17.5rem] items-start gap-3 rounded-2xl bg-white/90 p-3 shadow-[0_20px_40px_-16px_rgb(0_26_56/0.45),0_0_0_1px_rgb(0_42_87/0.08)] backdrop-blur-md', className)}>
      <img src={asset('logo.png')} alt="" width={36} height={36} className="size-9 shrink-0 rounded-[10px] bg-white p-1 ring-1 ring-[#e3eaed]" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-ink">{p.app}</span>
          <span className="text-[11px] text-stone">{p.now}</span>
        </div>
        <p className="text-[12.5px] font-semibold text-ink">{p.title}</p>
        <p className="text-[12.5px] text-ink/75">{p.body}</p>
      </div>
    </div>
  );
}

// Dossier d'un résident, vu selon le rôle
export function ResidentScreen({ role }: { role: Role }) {
  const r = useMessages().mock.resident;
  const full = role !== 'prepose';
  return (
    <div className="p-4 md:p-5">
      <div className="flex items-center gap-3">
        <Initials name={r.name} className="size-11 text-[14px]" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-[19px] font-bold leading-tight [font-stretch:88%]">{r.name}</p>
          <p className="text-[12px] text-stone">{r.room} · {r.age}</p>
        </div>
        {role === 'manager' && <FakeButton variant="quiet" className="hidden sm:inline-flex"><Icon name="download" className="size-3.5" />{r.export}</FakeButton>}
      </div>

      <div className="mt-4 flex gap-4 border-b border-[#e3eaed] text-[12px] font-medium">
        {(['notes', 'health', 'meds', 'docs'] as const).map((t) => (
          <span key={t} className={cx('relative pb-2', t === 'health' ? 'text-teal-ink' : 'text-stone', !full && (t === 'meds' || t === 'docs') && 'opacity-40')}>
            {r.tabs[t]}
            {t === 'health' && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-teal" />}
          </span>
        ))}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Card className="sm:col-span-2">
          <p className="mb-2 text-[11px] font-semibold text-stone">{r.alertsTitle}</p>
          <div className="flex flex-wrap gap-1.5">
            {r.alerts.map((a, i) => <Pill key={a} tone={i === 0 ? 'danger' : 'priority'} className="text-[11.5px]">{a}</Pill>)}
          </div>
        </Card>

        {full ? (
          <>
            <Card>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[11px] font-semibold text-stone">{r.profileTitle}</p>
                <span className="flex items-center gap-1 text-[11px] text-teal-ink"><Icon name="history" className="size-3.5" />{r.history}</span>
              </div>
              <dl className="space-y-1.5">
                {r.profile.map((p) => (
                  <div key={p.label} className="flex justify-between gap-3">
                    <dt className="text-stone">{p.label}</dt>
                    <dd className="text-right font-medium">{p.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
            <div className="space-y-3">
              <Card>
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-stone"><Icon name="lock" className="size-3.5" />{r.reserved}</p>
                <p>{r.reservedText}</p>
              </Card>
              {role === 'manager' && (
                <Card className="bg-navy text-white ring-0">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-haze"><Icon name="eye" className="size-3.5" />{r.auditTitle}</p>
                  <ul className="space-y-1.5">
                    {r.audit.map((a) => (
                      <li key={a.what} className="flex justify-between gap-3">
                        <span><span className="font-semibold">{a.who}</span> <span className="text-white/75">{a.what}</span></span>
                        <span className="shrink-0 text-white/60">{a.when}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          </>
        ) : (
          <div className="relative overflow-hidden rounded-xl ring-1 ring-[#e3eaed] sm:col-span-2">
            <div className="space-y-2 bg-white p-3.5 blur-[3px]" aria-hidden="true">
              {r.profile.slice(0, 4).map((p) => (
                <div key={p.label} className="flex justify-between"><span className="h-3 w-24 rounded bg-[#e3eaed]" /><span className="h-3 w-32 rounded bg-[#eef2f4]" /></div>
              ))}
            </div>
            <div className="absolute inset-0 flex items-center justify-center bg-white/55">
              <span className="flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[12px] font-semibold text-navy shadow-sm ring-1 ring-[#e3eaed]">
                <Icon name="lock" className="size-4" />{r.hidden}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Feuille d'administration des médicaments du jour
export function MarScreen() {
  const r = useMessages().mock.mar;
  const groups = [
    { key: 'late', label: r.late, tone: 'danger' as const },
    { key: 'due', label: r.due, tone: 'teal' as const },
    { key: 'later', label: r.later, tone: 'neutral' as const },
    { key: 'done', label: r.done, tone: 'positive' as const },
  ];
  return (
    <div className="space-y-3 p-4 md:p-5">
      <div className="flex items-end justify-between">
        <p className="font-display text-[19px] font-bold leading-tight [font-stretch:88%]">{r.title}</p>
        <span className="text-[12px] text-stone">{r.date}</span>
      </div>
      {groups.map((g) => {
        const doses = r.doses.filter((d) => d.state === g.key);
        return (
          <div key={g.key}>
            <Pill tone={g.tone} className="mb-1.5">{g.label}</Pill>
            {doses.map((d) => (
              <Card key={d.med} className={cx('flex flex-wrap items-center gap-3 p-3', g.key === 'late' && 'ring-[#f5c9c9]')}>
                <span className="w-11 shrink-0 font-semibold tabular-nums text-navy">{d.time}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{d.med}</p>
                  <p className="text-[12px] text-stone">{d.resident}</p>
                </div>
                {g.key === 'done'
                  ? <span className="flex items-center gap-1 text-[12px] font-semibold text-[#17703a]"><Icon name="check" className="size-4" strokeWidth={2.4} />{r.given}</span>
                  : g.key !== 'later' && (
                    <div className="flex gap-1.5">
                      <FakeButton variant="quiet">{r.notGiven}</FakeButton>
                      <FakeButton>{r.given}</FakeButton>
                    </div>
                  )}
              </Card>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// Horaires de la semaine : quarts, vacances, quart offert à l'équipe
const GRID: (('J' | 'S' | 'N' | 'V' | 'O' | null))[][] = [
  ['J', 'J', null, 'J', 'J', null, null],
  ['S', 'S', 'S', 'O', null, 'S', 'S'],
  ['J', null, 'J', 'J', 'J', 'J', null],
  ['N', 'N', 'V', 'V', 'V', null, 'N'],
];
export function ScheduleScreen() {
  const r = useMessages().mock.schedule;
  const sh = useMessages().mock.shifts;
  const chip = {
    J: 'bg-teal-wash text-teal-ink',
    S: 'bg-[#e5eef6] text-navy',
    N: 'bg-navy text-white',
    V: 'bg-[#f1ecfb] text-[#5b3aa6]',
    O: 'bg-[#fff1df] text-[#a14f00] outline-1 outline-dashed outline-lamp/60',
  };
  const label = { J: sh.day.name, S: sh.evening.name, N: sh.night.name, V: r.absence, O: r.offered };
  return (
    <div className="space-y-3 p-4 md:p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-display text-[19px] font-bold leading-tight [font-stretch:88%]">{r.title}</p>
          <p className="text-[12px] text-stone">{r.week}</p>
        </div>
        <div className="flex gap-1.5">
          <FakeButton variant="quiet">{r.myAbsences}</FakeButton>
          <FakeButton>{r.request}</FakeButton>
        </div>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[30rem] border-collapse text-[11.5px]">
          <thead>
            <tr className="text-stone">
              <th className="w-16 p-2" />
              {r.days.map((d) => <th key={d} className="p-2 text-center font-semibold">{d}</th>)}
            </tr>
          </thead>
          <tbody>
            {GRID.map((row, i) => (
              <tr key={r.people[i]} className="border-t border-[#eef2f4]">
                <th className="p-2 text-left font-semibold text-ink">{r.people[i]}</th>
                {row.map((c, j) => (
                  <td key={j} className="p-1">
                    {c && <span className={cx('flex h-7 items-center justify-center truncate rounded-md px-1 font-semibold', chip[c])}>{label[c]}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="flex items-start gap-2.5 bg-[#fff8ef] ring-[#f6dcb8]">
          <Icon name="horaires" className="mt-0.5 size-4 shrink-0 text-[#a14f00]" />
          <div>
            <p className="font-semibold">{r.offeredText}</p>
            <Pill tone="priority" className="mt-1.5">{r.overtime}</Pill>
          </div>
        </Card>
        <Card className="flex items-center gap-2.5">
          <Icon name="agenda" className="size-4 shrink-0 text-teal-ink" />
          <p className="font-semibold">{r.balance}</p>
        </Card>
      </div>
    </div>
  );
}

// Statistiques : chiffres clés, catégories, résidents à surveiller
export function StatsScreen() {
  const r = useMessages().mock.stats;
  const max = Math.max(...r.categories.map((c) => c.value));
  return (
    <div className="space-y-3 p-4 md:p-5">
      <div className="flex items-end justify-between">
        <p className="font-display text-[19px] font-bold leading-tight [font-stretch:88%]">{r.title}</p>
        <Pill>{r.period}</Pill>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {r.keyFigures.map((k) => (
          <Card key={k.label} className="p-3">
            <p className="text-[11px] text-stone">{k.label}</p>
            <p className="font-display text-[22px] font-bold leading-tight text-navy [font-stretch:85%]">{k.value}</p>
            <p className="truncate text-[10.5px] text-stone">{k.hint}</p>
          </Card>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1.3fr_1fr]">
        <Card>
          <p className="mb-2.5 text-[11px] font-semibold text-stone">{r.byCategory}</p>
          <ul className="space-y-1.5">
            {r.categories.map((c) => (
              <li key={c.label} className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-2">
                <span className="truncate">{c.label}</span>
                <span className="h-2.5 rounded-full bg-[#eef2f4]">
                  <span className="block h-full rounded-full bg-teal" style={{ width: `${(c.value / max) * 100}%` }} />
                </span>
                <span className="text-right tabular-nums text-stone">{c.value}%</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <p className="mb-2 text-[11px] font-semibold text-stone">{r.watch}</p>
          <ul className="space-y-2">
            {r.watchItems.map((w) => (
              <li key={w.resident} className="flex gap-2">
                <Initials name={w.resident} className="size-6 text-[10px]" />
                <div className="min-w-0">
                  <p className="font-semibold">{w.resident}</p>
                  <p className="text-[11.5px] text-[#a14f00]">{w.flag}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

// Messagerie : annonce de la direction avec confirmation de lecture
export function MessagesScreen() {
  const r = useMessages().mock.messages;
  return (
    <div className="space-y-3 p-4 md:p-5">
      <p className="font-display text-[19px] font-bold leading-tight [font-stretch:88%]">{r.title}</p>
      <Card className="border-l-4 border-navy">
        <Pill tone="navy">{r.announcement}</Pill>
        <p className="mt-2">{r.announcementText}</p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11.5px] text-stone">{r.readBy}</span>
          <FakeButton><Icon name="check" className="size-3.5" strokeWidth={2.4} />{r.confirm}</FakeButton>
        </div>
      </Card>
      <Card>
        <p className="mb-2 text-[11px] font-semibold text-stone">{r.thread}</p>
        <div className="space-y-2">
          {r.chat.map((c, i) => (
            <div key={c.text} className={cx('flex', i % 2 ? 'justify-end' : 'justify-start')}>
              <p className={cx('max-w-[80%] rounded-2xl px-3 py-2', i % 2 ? 'rounded-br-md bg-teal-ink text-white' : 'rounded-bl-md bg-[#eef2f4]')}>
                <span className="block text-[10.5px] font-semibold opacity-75">{c.who}</span>{c.text}
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
