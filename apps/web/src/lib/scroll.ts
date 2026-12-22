import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router';

// Une page ouverte par un lien commence en haut ; « Précédent » garde la
// position que le navigateur restaure.
export function useScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useLayoutEffect(() => {
    if (type === 'PUSH') window.scrollTo(0, 0);
  }, [pathname, type]);
}
