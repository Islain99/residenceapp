import type fr from '../fr/residences';
import type { Translation } from '../types';

export default {
  title: 'Designed for the reality of Québec residences',
  intro: 'A 30-unit RPA and an intermediate resource don’t have the same teams or the same obligations. Havria adapts to your facility, not the other way around.',
  typesLabel: 'Type of facility',
  types: {
    rpa: {
      name: 'Private seniors’ residences',
      short: 'RPA',
      body: 'Teams that take over from each other day, evening and night, residents with varying autonomy, families to keep informed.',
      points: [
        'The handover replaces the logbook and paper sheets',
        'Residents’ appointments and transport in the day’s handover',
        'Schedules and replacements managed in one place',
      ],
    },
    ri: {
      name: 'Intermediate resources',
      short: 'RI',
      body: 'Users with specific needs, precise instructions to pass on, observations to record rigorously.',
      points: [
        'Priority instructions confirmed by every worker',
        'A log for each user, with the history of every correction',
        'The incident and accident register, from report to analysis',
      ],
    },
  },
  adapt: {
    title: 'Your residence, your settings',
    body: 'Each module is enabled to fit your needs, role by role: hidden, read only or full. Attendants with read-only access to medications, a residence that doesn’t use schedules: it’s all adjustable, and turning a module back on brings its data back.',
  },
  profilesTitle: 'What everyone gains',
  profiles: [
    { role: 'Attendants', gain: 'Less paper, more time with residents', body: 'A clear handover on arrival, notes dictated by voice, follow-ups you no longer have to hunt for.' },
    { role: 'Nurses', gain: 'Instructions that actually get through', body: 'Every priority instruction is confirmed by the team. Health records and medications stay up to date, with their history.' },
    { role: 'Managers', gain: 'An organized team without chasing information', body: 'Schedules, absences, replacements, incidents: everything in one place, and every action traced.' },
    { role: 'Directors', gain: 'A reliable overview, without reading pages of logbook', body: 'Resident and incident statistics compared with the previous period, and an audit log to answer requests.' },
  ],
  multi: {
    title: 'More than one facility?',
    body: 'Each residence keeps its own data, settings and team. Platform administrators manage residences without ever seeing what’s in the records.',
  },
} satisfies Translation<typeof fr>;
