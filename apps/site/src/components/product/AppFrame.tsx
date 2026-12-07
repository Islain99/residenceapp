// Fenêtre de l'application telle qu'elle apparaît sur le site : barre du haut
// de Havria (mêmes onglets et icônes que apps/web), puis l'écran présenté.
// Reproduction illustrative avec des données fictives : les « boutons » ne
// sont pas interactifs et l'ensemble est lu comme une seule image.
import type { ReactNode } from 'react';
import { useMessages } from '../../i18n';
import { asset } from '../../lib/asset';
import { cx } from '../../lib/cx';
import { Icon, type IconName } from '../Icon';

export type ScreenNav = 'handover' | 'journal' | 'followUps' | 'messages' | 'residents' | 'mar' | 'schedule' | 'statistics' | 'admin';

const TABS: { key: ScreenNav; icon: IconName; from?: 'sm' | 'md' | 'lg' }[] = [
  { key: 'handover', icon: 'releve' },
  { key: 'journal', icon: 'journal' },
  { key: 'followUps', icon: 'suivis', from: 'sm' },
  { key: 'messages', icon: 'messages', from: 'sm' },
  { key: 'residents', icon: 'residents', from: 'md' },
  { key: 'mar', icon: 'medicaments', from: 'lg' },
  { key: 'schedule', icon: 'horaires', from: 'lg' },
  { key: 'statistics', icon: 'statistiques', from: 'lg' },
  { key: 'admin', icon: 'admin', from: 'lg' },
];
const FROM = { sm: 'hidden sm:flex', md: 'hidden md:flex', lg: 'hidden lg:flex' };

export function AppFrame({ active, label, children, className, bodyClassName }: {
  active: ScreenNav; label: string; children: ReactNode; className?: string; bodyClassName?: string;
}) {
  const m = useMessages().mock;
  return (
    <figure aria-label={`${m.frameLabel} : ${label}`} role="img"
      className={cx('screen relative overflow-hidden rounded-[1.25rem] bg-white shadow-[0_0_0_1px_rgb(0_42_87/0.08),0_30px_60px_-20px_rgb(0_26_56/0.35),0_12px_24px_-12px_rgb(0_26_56/0.18)]', className)}>
      <div aria-hidden="true" inert className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-[#e3eaed] bg-white px-4">
          <div className="flex shrink-0 items-center gap-2 py-3">
            <img src={asset('logo.png')} alt="" className="size-6" width={24} height={24} />
            <span className="hidden font-display text-[15px] font-bold text-navy [font-stretch:90%] sm:inline">Havria</span>
          </div>
          <div className="flex min-w-0 flex-1 items-stretch gap-0.5 self-stretch">
            {TABS.map((tab) => (
              <span key={tab.key}
                className={cx('relative flex items-center gap-1.5 px-2.5 text-[12.5px] font-medium',
                  tab.from && FROM[tab.from],
                  tab.key === active ? 'text-teal-ink' : 'text-stone')}>
                <Icon name={tab.icon} className="size-4" />
                <span className={tab.key === active ? 'hidden sm:inline' : 'sr-only'}>{m.nav[tab.key]}</span>
                {tab.key === active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-teal" />}
              </span>
            ))}
          </div>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-teal-wash text-[11px] font-semibold text-teal-ink">JL</span>
        </div>
        <div className={cx('relative flex-1 bg-[#f4f7f8]', bodyClassName)}>{children}</div>
      </div>
    </figure>
  );
}

// Petits éléments communs aux écrans
export function Pill({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'teal' | 'priority' | 'danger' | 'positive' | 'navy'; className?: string }) {
  const tones = {
    neutral: 'bg-[#eaf0f2] text-stone',
    teal: 'bg-teal-wash text-teal-ink',
    priority: 'bg-[#fdefd9] text-[#a14f00]',
    danger: 'bg-[#fde4e4] text-[#a61b1b]',
    positive: 'bg-[#dcf5e6] text-[#17703a]',
    navy: 'bg-navy text-white',
  };
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', tones[tone], className)}>{children}</span>;
}

export function FakeButton({ children, variant = 'primary', className }: { children: ReactNode; variant?: 'primary' | 'quiet' | 'priority'; className?: string }) {
  const v = {
    primary: 'bg-teal-ink text-white',
    quiet: 'bg-white text-ink ring-1 ring-[#d3dde2]',
    priority: 'bg-[#a14f00] text-white',
  };
  return <span className={cx('inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] font-semibold', v[variant], className)}>{children}</span>;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-xl bg-white p-3.5 ring-1 ring-[#e3eaed]', className)}>{children}</div>;
}

export function Initials({ name, className }: { name: string; className?: string }) {
  const parts = name.replace(/^(M\.|Mme|Mr\.|Mrs\.|Ms\.)\s+/, '').split(' ');
  const text = (parts[0]?.[0] ?? '') + (parts[parts.length - 1]?.[0] ?? '');
  return <span className={cx('flex shrink-0 items-center justify-center rounded-full bg-[#e5eef6] font-semibold text-navy', className ?? 'size-7 text-[11px]')}>{text}</span>;
}
