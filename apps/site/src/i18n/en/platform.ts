import type fr from '../fr/platform';
import type { Translation } from '../types';

export default {
  title: 'Everything that keeps a residence running, finally together',
  intro: 'Havria replaces the logbook, handover sheets and a good share of the paperwork. Here are the four main areas it covers.',
  areasLabel: 'Platform areas',
  areas: [
    {
      id: 'communication',
      name: 'Communication and handover',
      pitch: 'Information passes from one shift to the next without getting lost.',
      points: [
        'A handover that shows each person what happened since their last shift',
        'Priority instructions confirmed by every team member',
        'Assigned follow-ups, internal messaging and announcements with read confirmation',
      ],
    },
    {
      id: 'residents',
      name: 'Resident follow-up',
      pitch: 'A complete, up-to-date record you can check in seconds.',
      points: [
        'Each resident’s profile, health record and documents',
        'Shift alerts, visible to the whole team',
        'The medication administration record, dose by dose',
      ],
    },
    {
      id: 'staff',
      name: 'Staff management',
      pitch: 'Clear schedules and replacements found faster.',
      points: [
        'The team’s shifts, week by week',
        'Time-off requests and vacation banks',
        'Open shifts offered to the team, with an overtime warning',
      ],
    },
    {
      id: 'compliance',
      name: 'Management and compliance',
      pitch: 'An overview for management, and a trace of every action.',
      points: [
        'An incident and accident register, from report to closure',
        'Statistics compared with the previous period',
        'An audit log and full export of a resident’s record',
      ],
    },
  ],
  everywhere: {
    title: 'At the station, on the tablet, in your pocket',
    body: 'Havria runs in the browser, on computers, tablets and phones. On phones and tablets it installs like an app, straight from the browser, and sends notifications that never show a resident’s name.',
    points: ['French and English, for the whole team', 'Voice dictation for notes', 'Nothing to install on your servers'],
  },
  demoHook: {
    title: 'The rest is better seen live',
    body: 'In a demo, we walk through Havria with you, on sample data, following a typical day at your residence.',
  },
} satisfies Translation<typeof fr>;
