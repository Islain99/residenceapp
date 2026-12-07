import type fr from '../fr/common';
import type { Translation } from '../types';

export default {
  brand: 'Havria',
  skip: 'Skip to content',
  nav: {
    label: 'Main navigation',
    home: 'Home',
    platform: 'Platform',
    residences: 'For residences',
    security: 'Security',
    contact: 'Demo',
    menu: 'Menu',
    openMenu: 'Open menu',
    closeMenu: 'Close menu',
    homeLink: 'Havria, home',
  },
  cta: {
    demo: 'Book a demo',
    discover: 'Discover Havria',
    platform: 'Discover the platform',
    contact: 'Contact us',
    account: 'Sign in',
    platformMore: 'See the platform',
    security: 'Read about security',
  },
  depot: {
    busy: 'Your request is on its way',
    done: 'On its way',
    doneMessage: 'On its way. Opening the demo page.',
  },
  lang: {
    label: 'Language',
    switchTo: 'Français',
    switchToLong: 'Lire cette page en français',
  },
  footer: {
    backToTop: 'Back to top',
    tagline: 'Logbook, shift handover and resident follow-up, brought together for residence teams.',
    product: 'Product',
    company: 'Havria',
    pwa: 'Web app you can install on phones and tablets from the browser.',
    rights: 'Havria. All rights reserved.',
    email: 'Email us',
  },
  notFound: {
    title: 'This page doesn’t exist',
    body: 'The address may have changed. Every page of the site is in the menu.',
    back: 'Back to home',
  },
  seo: {
    siteName: 'Havria',
    home: {
      title: 'Havria — Management software for residences',
      description: 'Shift handover, logbook, resident records, medications, incidents and schedules in one bilingual web platform, built for residences.',
    },
    platform: {
      title: 'The platform — Havria',
      description: 'Communication and handover, resident follow-up, staff management and compliance: what Havria changes in the daily life of a residence.',
    },
    residences: {
      title: 'For residences — Havria',
      description: 'How Havria adapts to each residence: modules enabled role by role, and a workspace designed for attendants, nurses, managers and directors.',
    },
    security: {
      title: 'Security and privacy — Havria',
      description: 'Role-based permissions, audit log, change history, two-factor authentication, automatic sign-out and tools for Law 25 access requests.',
    },
    contact: {
      title: 'Book a demo — Havria',
      description: 'Tell us about your residence: we’ll show you Havria with sample data, based on the way your team works.',
    },
    notFound: {
      title: 'Page not found — Havria',
      description: 'This page doesn’t exist.',
    },
  },
} satisfies Translation<typeof fr>;
