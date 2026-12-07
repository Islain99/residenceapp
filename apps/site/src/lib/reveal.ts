// Apparition au défilement : les éléments marqués data-reveal apparaissent
// une fois, quand ils entrent à l'écran (styles dans index.css). Sans
// JavaScript ou avec « réduire les animations », tout est visible d'emblée.
import { useEffect } from 'react';
import { useLocation } from 'react-router';

export function useRevealOnScroll() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.documentElement.classList.add('js');
    const items = document.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-visible)');
    if (!('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    items.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [pathname]);
}
