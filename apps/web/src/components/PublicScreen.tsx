// Cadre des pages publiques (connexion, mot de passe) : le formulaire au centre
// des anneaux animés. Toujours sur fond bleu nuit, quel que soit le thème.
// `open` (connexion réussie) : les anneaux s'écartent avant d'entrer.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../lib/cx';
import { LanguageSwitch } from './LanguageSwitch';
import { PortalRings } from './PortalRings';

export function PublicScreen({ title, intro, open = false, children }: { title: string; intro?: string; open?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className={cx('portal', open && 'portal-open')}>
      <PortalRings />
      <header className="relative flex items-center justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-7">
        <span className="text-2xl font-bold tracking-tight">{t('common.appName')}</span>
        <LanguageSwitch />
      </header>
      <main className="portal-form relative m-auto w-full max-w-[25rem] px-5 pt-6 pb-20">
        <div className="portal-rise text-center">
          <img src="/logo-dark.png" alt="" className="mx-auto size-20 object-contain" />
          <h1 className="mt-4 text-4xl font-bold tracking-tight">{title}</h1>
          {intro && <p className="mt-2 text-muted">{intro}</p>}
        </div>
        <div className="portal-rise mt-8" style={{ animationDelay: '90ms' }}>{children}</div>
      </main>
    </div>
  );
}
