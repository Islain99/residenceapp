// Cadre des pages publiques (connexion, mot de passe) : la maison d'un côté,
// le formulaire de l'autre ; sur téléphone, la maison en haut.
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { dayPeriod } from '../lib/dayPeriod';
import { HouseScene } from './HouseScene';
import { LanguageSwitch } from './LanguageSwitch';
import { Logo } from './Logo';

export function PublicScreen({ title, intro, open = false, children }: { title: string; intro?: string; open?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const [period] = useState(() => dayPeriod());
  return (
    <main className="flex min-h-dvh flex-col lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(28rem,1fr)]">
      <div className="h-[30dvh] min-h-44 shrink-0 overflow-hidden lg:sticky lg:top-0 lg:h-dvh">
        <HouseScene period={period} open={open} className="size-full" />
      </div>
      <div className="flex flex-1 flex-col px-5 pt-5 pb-8 sm:px-10 lg:py-8">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2.5 text-2xl font-bold tracking-tight"><Logo className="size-11" />{t('common.appName')}</span>
          <LanguageSwitch />
        </div>
        <div className="mx-auto my-auto w-full max-w-md pt-8">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          {intro && <p className="mt-2 text-muted">{intro}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </main>
  );
}
