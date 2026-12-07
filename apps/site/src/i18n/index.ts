// Site bilingue (i18next). Une instance par langue, créée d'avance : la
// langue vient de l'adresse (/… en français, /en/… en anglais), jamais d'un
// réglage caché. Le pré-rendu (entry-server.tsx) et le navigateur produisent
// donc exactement le même texte.
//
// Les textes sont des objets typés (i18n/fr/*.ts, i18n/en/*.ts). Les
// composants les lisent avec useMessages() : m.home.hero.title. Une clé
// absente ou mal écrite fait échouer la compilation.
import { createInstance, type i18n as I18n } from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import type { Lang } from '../lib/pages';
import en from './en';
import fr from './fr';

export type Messages = typeof fr;

function make(lang: Lang): I18n {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: { fr: { translation: fr }, en: { translation: en } },
    lng: lang,
    fallbackLng: 'fr',
    initAsync: false,   // ressources en mémoire : prêtes tout de suite
    interpolation: { escapeValue: false },
  });
  return instance;
}

export const I18N: Record<Lang, I18n> = { fr: make('fr'), en: make('en') };

export const messagesOf = (lang: Lang) => (lang === 'en' ? en : fr) as Messages;

// Textes de la langue courante (celle du I18nextProvider le plus proche)
export function useMessages(): Messages {
  const { i18n } = useTranslation();
  return messagesOf(i18n.language === 'en' ? 'en' : 'fr');
}

export function useLang(): Lang {
  const { i18n } = useTranslation();
  return i18n.language === 'en' ? 'en' : 'fr';
}

// Remplace {{nom}} dans un texte
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(values[k] ?? ''));

export const localeOf = (lang: Lang) => (lang === 'en' ? 'en-CA' : 'fr-CA');
