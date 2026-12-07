// Passage à l'autre langue, sur la même page
import { Link, useLocation } from 'react-router';
import { useLang, useMessages } from '../i18n';
import { cx } from '../lib/cx';
import { pageOfPath, pathOf } from '../lib/pages';
import { Icon } from './Icon';

export function LanguageSwitch({ tone = 'light', className }: { tone?: 'light' | 'dark'; className?: string }) {
  const m = useMessages().common.lang;
  const lang = useLang();
  const { pathname } = useLocation();
  const other = lang === 'fr' ? 'en' : 'fr';
  const to = pathOf(pageOfPath(pathname) ?? 'home', other);
  return (
    <Link to={to} hrefLang={other === 'en' ? 'en-CA' : 'fr-CA'} lang={other === 'en' ? 'en-CA' : 'fr-CA'}
      title={m.switchToLong} viewTransition
      onClick={() => { try { localStorage.setItem('lang', other); } catch { /* stockage bloqué */ } }}
      className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[0.95rem] font-medium transition-colors', className,
        tone === 'dark' ? 'text-white/80 hover:text-white' : 'text-stone hover:text-ink')}>
      <Icon name="globe" className="size-[1.1rem]" />
      {m.switchTo}
    </Link>
  );
}
