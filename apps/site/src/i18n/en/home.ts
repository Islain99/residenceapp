import type fr from '../fr/home';
import type { Translation } from '../types';

export default {
  hero: {
    questions: [
      'A MISSED\nINSTRUCTION?',
      'WHERE’S THE\nLOGBOOK?',
      'A LOST\nFOLLOW-UP?',
      'NEED A\nREPLACEMENT?',
    ],
    answers: [
      'EVERYTHING\nGETS THROUGH.',
      'ALL IN\nONE PLACE.',
      'EVERY TASK\nHAS AN OWNER.',
      'THE TEAM\nIS ORGANIZED.',
    ],
    tagline: 'Havria brings together shift handover, resident follow-up and team organization for residences.',
    charmLabel: 'Swing the key to flip the page',
  },
  problems: {
    title: 'What gets lost between two shifts',
    intro: 'In many residences, information still travels on paper, by word of mouth and by text message. Every handover becomes a risk.',
    items: [
      { title: 'Information lost at shift change', body: 'An instruction given out loud at 3 p.m. doesn’t always reach the night team.' },
      { title: 'Paper records that are hard to find', body: 'The logbook, handover sheets and resident files pile up at the nursing station.' },
      { title: 'Scattered communication', body: 'Texts, bulletin board, calls, sticky notes: nobody has the full picture.' },
      { title: 'Forgotten follow-ups', body: 'Call a family back, renew a prescription: nothing says who’s taking care of it.' },
      { title: 'Absences that are hard to manage', body: 'Finding a replacement the night before, by phone, while keeping an eye on overtime.' },
      { title: 'Little visibility for management', body: 'Knowing what really goes on means reading pages, or asking around.' },
    ],
  },
  deal: {
    title: ['Four areas.', 'One platform.'],
    hint: 'Scroll to reveal them.',
    after: 'Everything that keeps a residence running, in one place.',
  },
  how: {
    title: 'One platform, from the first word to the last action',
    intro: 'Havria replaces logbooks, handover sheets and scattered messages with a simple routine the whole team follows the same way.',
    steps: [
      { title: 'Record', body: 'Every observation goes into the resident’s log, typed or dictated, with its category. Important instructions are flagged as priority.' },
      { title: 'Hand over', body: 'At the start of a shift, the handover shows what happened since the last one: priority instructions first, each one confirmed.' },
      { title: 'Follow up', body: 'Something to do becomes a follow-up assigned to a person or to the team, until it’s marked done.' },
    ],
  },
  modules: {
    title: 'A glimpse of what changes',
    intro: 'A few screens among many. We’ll show you the rest in a demo, based on how your residence really works.',
    tabsLabel: 'Havria previews',
    more: 'Many more tools, shown in the demo.',
    items: {
      handover: { name: 'The handover', body: 'On arrival, everyone sees what happened since their last shift. Important instructions come first.' },
      resident: { name: 'The resident record', body: 'Everything you need to know about a resident in one place, and only what your role allows you to see.' },
      mar: { name: 'Medications', body: 'Today’s administration record, clear at a glance: what’s late, what’s due.' },
      schedule: { name: 'Schedules', body: 'Shifts, time off and replacements, without a paper chart or a chain of texts.' },
    },
  },
  teams: {
    title: 'Everyone sees what they need',
    intro: 'The same record doesn’t look the same to everyone. Permissions follow each person’s role.',
    rolesLabel: 'Role',
    roles: {
      prepose: { name: 'Attendant', body: 'Reads the handover on arrival, records what happens, takes on follow-ups. Sees the alerts that matter for the shift, not the full health record.' },
      nurse: { name: 'Nurse', body: 'Writes priority instructions, corrects or cancels a note, manages residents, their health records and their medications.' },
      manager: { name: 'Manager', body: 'Everything a nurse does, plus the team, schedules, absences, the audit log and record export.' },
    },
  },
  security: {
    title: 'Protected information, traceable actions',
    intro: 'Havria handles health information. Security is part of every screen, not an option to turn on.',
    items: [
      { title: 'Role-based permissions', body: 'Each person only accesses what their role allows. The server refuses the rest.' },
      { title: 'Audit log', body: 'Who viewed or changed what, and when. Nothing is erased.' },
      { title: 'Two-factor authentication', body: 'Required for managers and platform administrators.' },
      { title: 'Shared devices', body: 'Automatic sign-out after 15 minutes of inactivity at the shared station, by default.' },
    ],
  },
  finalCta: {
    title: 'Discover a new way to run your residence.',
    body: 'A personalized demo, with sample data, based on the reality of your residence.',
  },
} satisfies Translation<typeof fr>;
