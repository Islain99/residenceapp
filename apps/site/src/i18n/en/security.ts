import type fr from '../fr/security';
import type { Translation } from '../types';

export default {
  title: 'Resident privacy, taken seriously',
  intro: 'A residence entrusts Havria with health information. Here are the mechanisms built into the app to protect it, and to know at any time who did what.',
  groups: [
    {
      name: 'Where your data lives',
      items: [
        { title: 'Hosting in Canada', status: 'In progress', body: 'Residence data will be hosted in Canada, in the Canadian cloud region. The move is under way: we’ll tell you during the demo where it stands.' },
        { title: 'Encrypted connections', body: 'Everything that travels between the device and the server goes through an encrypted connection, at the nursing station and on the phone.' },
        { title: 'A demo without real data', body: 'The demo uses fictional residents. No real information is needed to discover Havria.' },
      ],
    },
    {
      name: 'Who can see what',
      items: [
        { title: 'Role-based permissions', body: 'Attendant, nurse, manager: each person only accesses what their role allows. The server checks every request; the screen simply reflects those rules.' },
        { title: 'Protection of sensitive information', body: 'The full health profile and restricted notes are only visible to nurses and managers. Each residence sees only its own data.' },
        { title: 'Notifications without names', body: 'A notification announces an instruction, a message or a follow-up, without ever showing a resident’s name or the content. You have to open the app.' },
      ],
    },
    {
      name: 'What stays on record',
      items: [
        { title: 'Change history', body: 'A corrected note or health record keeps its previous version. A cancelled note stays visible, with its reason. Nothing is deleted.' },
        { title: 'Audit log', body: 'Sensitive views and changes are recorded: who, what, when. The manager consults it in her residence’s administration.' },
      ],
    },
    {
      name: 'Who can sign in',
      items: [
        { title: 'Two-factor authentication', body: 'Required for managers and platform administrators: a code from an authenticator app at every sign-in, with backup codes.' },
        { title: 'Automatic sign-out', body: 'A session closes after a period of inactivity, shorter on a device shared at the station. No resident data is kept offline.' },
      ],
    },
    {
      name: 'Law 25',
      items: [
        { title: 'Access requests', body: 'Full export of a resident’s record helps the residence respond to a request for access to personal information.' },
      ],
    },
  ],
  disclaimer: 'Havria provides tools that help your residence protect personal information. They don’t replace your own policies or the advice of your legal counsel, and the app does not hold any official certification.',
  demoHook: {
    title: 'Questions about data protection?',
    body: 'We’re happy to discuss them during the demo, with the person in charge of personal information protection at your residence.',
  },
} satisfies Translation<typeof fr>;
