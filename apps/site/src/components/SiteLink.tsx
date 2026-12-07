// Lien vers une page du site, dans la langue courante. Transition douce entre
// les pages quand le navigateur la permet (View Transitions).
import type { ComponentProps } from 'react';
import { Link, NavLink } from 'react-router';
import { useLang } from '../i18n';
import { pathOf, type PageId } from '../lib/pages';

type Props = Omit<ComponentProps<typeof Link>, 'to'> & { page: PageId; hash?: string };

export function SiteLink({ page, hash, ...rest }: Props) {
  const lang = useLang();
  return <Link to={pathOf(page, lang) + (hash ? `#${hash}` : '')} viewTransition {...rest} />;
}

type NavProps = Omit<ComponentProps<typeof NavLink>, 'to'> & { page: PageId };

export function SiteNavLink({ page, ...rest }: NavProps) {
  const lang = useLang();
  return <NavLink to={pathOf(page, lang)} end viewTransition {...rest} />;
}
