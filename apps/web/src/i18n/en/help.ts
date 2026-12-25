import type fr from '../fr/help';
import type { Translation } from '../types';

export default {
  nav: 'Help',
  title: 'Help',
  subtitle: 'User guides by role and a guided tour of the app.',
  startTour: 'Start the guided tour',
  tourHint: 'About 2 minutes: the tour shows where everything is, screen by screen.',
  chooseRole: 'Guide for',
  roles: {
    prepose: 'Care attendant',
    infirmiere: 'Nurse',
    responsable: 'Manager',
    intervenant: 'External professional',
    admin: 'Platform administration',
    super_admin: 'Super administration',
  },
  general: {
    title: 'For everyone',
    install: {
      title: 'Install the app on a phone',
      body: 'iPhone and iPad: open the address in Safari, tap Share, then “Add to Home Screen”.\nAndroid: open the address in Chrome, menu ⋮, then “Install app”.\nAfterwards, always open the app from its icon.',
    },
    notifications: {
      title: 'Get notifications',
      body: 'My profile › Notifications › “Turn on for this device”, then accept the phone’s prompt.\nA notification never shows a resident’s name or the text of a message: you have to open the app.\nOn iPhone, only once the app has been added to the Home Screen.',
    },
    shared: {
      title: 'Shared computer or tablet at the station',
      body: 'Check “Shared device” when signing in.\nThe session closes after 15 minutes without activity (set by the administration), and when the browser is closed.\nAlways sign out when you leave.',
    },
    privacy: {
      title: 'Privacy (Quebec Law 25)',
      body: 'Only record what is useful for the resident’s care and safety.\nEvery time a file is viewed, it is written to the audit log.\nNothing is deleted: a note is corrected or cancelled with a reason, and the history stays.',
    },
    contact: {
      title: 'Write to the administrators',
      body: 'Contact menu (in “More” on a phone): report a problem with the app or suggest an improvement.\nYour request is private: neither your colleagues nor the manager see it. The reply arrives on the same page.\nDon’t name any resident: the administrators have no access to files.',
    },
    language: {
      title: 'Language and appearance',
      body: 'My profile › Appearance: French or English, light or dark theme.',
    },
  },
  guides: {
    prepose: {
      intro: 'Your day: read the handover when you arrive, record what happens, take care of follow-ups.',
      handover: {
        title: 'At the start of a shift: the handover',
        body: 'Open the Handover tab: what happened since your last handover.\nRead each priority instruction and tap “I’ve read this instruction”.\nConfirm management announcements (“I’ve read this announcement”).\nTap “I’ve reviewed the handover”: ordinary notes are marked as read.',
      },
      notes: {
        title: 'Write a note',
        body: 'Journal › “New note”: resident, category, what happened and what you did.\nThe microphone lets you dictate instead of typing.\nYou can correct your note for 24 hours; the previous version is kept.',
      },
      followUps: {
        title: 'Follow-ups',
        body: 'Follow-ups: actions to take that come from a note.\n“I’ll take it” to take a team follow-up, “Mark done” when it is settled (a short closing note helps the next shift).\nAn overdue follow-up shows in red.',
      },
      messages: {
        title: 'Messages',
        body: 'Private messages, groups, the whole-team thread and announcements.\nA message can be edited or withdrawn for 15 minutes; nothing is deleted.\nDo not write there what belongs in a resident’s file: the journal is the record.',
      },
      agenda: {
        title: 'Agenda and schedule',
        body: 'Agenda: residents’ appointments and activities; those in the next 24 hours appear in the handover.\nSchedule: your shifts for the week.\nOn a phone, both pages are in the “More” menu.',
      },
      residents: {
        title: 'Residents',
        body: 'Each resident’s file: room, emergency contact, special instructions, and their notes.',
      },
      medications: {
        title: 'Medications',
        body: 'Medications: today’s administration record, by time; late doses come first.\nTap “Given” after the dose is taken. “Not given”: refused, held or missed, with the reason.\nAs-needed dose: “Give”, with the reason (e.g. pain).\nA data-entry mistake is cancelled with a reason (yours: within 24 hours); it stays visible, struck through.\nThe resident’s alerts (allergies, risks, diet) show with each dose.',
      },
      incidents: {
        title: 'Report an incident or accident',
        body: 'Incidents › “Report” (or from the resident’s page): when, where, what happened, what you did.\nSeverity A or B: incident (the resident wasn’t affected); C to I: accident.\nYou can complete your report until the nurse starts the analysis.\nThe nurse and the manager are told right away.',
      },
      absences: {
        title: 'Absences and offered shifts',
        body: 'Schedule › My absences › “Request leave”: vacation (14 days’ notice by default), personal or family leave, training. The preview shows the shifts affected and your vacation balance; the manager approves or refuses.\n“I can’t come in”: illness or emergency, for today or tomorrow. It applies right away and the manager is told. Don’t write medical information.\nA pending request can be cancelled; for an approved absence: “Ask to cancel”.\nSchedule › Offered shifts: “I’m available” for a shift to fill in your role. The manager chooses; if no one is chosen an hour before the shift, the first person available is confirmed automatically.',
      },
      trainings: {
        title: 'Training',
        body: 'Training: your training to do (most urgent first), optional and completed. Open a training and view each item: confirm a document with “I’ve read this document”; a video or audio counts once playback is (nearly) finished.\nIf there’s a quiz, it opens once everything is viewed; try as many times as needed. Correct answers show after you pass.\nOnce completed: “Download certificate” (PDF). A certification (CPR, PDSB…) is to renew within 30 days before it expires; an alert reminds you.',
      },
    },
    infirmiere: {
      intro: 'On top of the team’s work: priority instructions, corrections, managing residents.',
      priority: {
        title: 'Priority instructions',
        body: 'Check “Priority” when writing a note: each employee will have to confirm it one by one at their handover.\nEmployees on shift get a notification.\nAn instruction corrected in substance must be read again by everyone.',
      },
      corrections: {
        title: 'Correct or cancel a note',
        body: 'You can correct any note, at any time; every version is kept.\nCancelling a note requires a reason; it stays visible, struck through.',
      },
      residents: {
        title: 'Manage residents',
        body: 'Residents › “Add a resident”; edit a file; record a departure.\nRestricted notes: visible only to the nurse and the manager.\nA resident’s statistics: trends by month or by year (falls, sleep…).',
      },
      announcements: {
        title: 'Announcements',
        body: 'Messages › Announcements: post an instruction for the whole team.\nEveryone confirms reading it; “Read by N, see who’s missing”.',
      },
      health: {
        title: 'Health record and medications',
        body: 'Resident page › Health record: allergies, level of care, resuscitation, mobility, risks, diet, diagnoses, physician and pharmacy. Each change keeps the previous version.\nCare attendants see only the alerts (not the diagnoses or contact details).\nMedications: add, correct a data-entry mistake, stop with a reason. A dose or time change: stop it, then add the new one.\nDocuments: prescriptions, results, letters (PDF or photo); a removed document is archived, never deleted.',
      },
      incidents: {
        title: 'Analyze an incident or accident',
        body: 'Incidents: the whole register, with the year’s figures and the CSV export.\n“Analyze”: causes, then measures to prevent it from happening again.\nClosing requires the analysis, the measures and, for an accident, the date the family or representative was told.\nA report made by mistake is cancelled with a reason; a closed report is reopened with a reason.',
      },
      statistics: {
        title: 'Statistics',
        body: 'Statistics menu (nurse, manager), Residents tab: the month’s or year’s notes compared with the previous period, residents to keep an eye on (repeated falls, more priority instructions, many more notes than usual, doses not given), occupancy and ages, a table by resident you sort with a click.\nIncidents tab: reports compared with the previous year, residents at risk (at least two falls in 90 days), breakdowns by severity, type, location, time and day, time to analysis and to closing.\nIn a resident’s statistics: doses given and not given, their incidents.',
      },
    },
    responsable: {
      intro: 'On top of everything the nurse does: the team, the residence’s settings and compliance.',
      security: {
        title: 'Two-factor authentication',
        body: 'Required for your account: a code from your authenticator app at each sign-in.\nKeep your backup codes somewhere safe; new ones can be generated in My profile.\nLost phone and codes: the platform administration resets your two-factor authentication.',
      },
      absences: {
        title: 'Absences and replacements',
        body: 'Schedule › Absences: requests to handle (short notice, blackout period, too many absent, over balance), shifts to fill, upcoming absences, history, vacation balances.\nA shift to fill: “Offer to the team” (same role only) or “Choose a replacement”; the week’s hours show, with a warning above the threshold (40 h by default).\nReminder if a shift isn’t filled 12 hours before; the first person available is confirmed automatically an hour before (purple in the schedule).\nBalances: enter each employee’s yearly entitlement (year starting May 1) and adjustments.\nAdministration › Absences: illness applied right away or not, notice, maximum absent, thresholds, blackout periods.',
      },
      trainings: {
        title: 'Team training',
        body: 'Training › Catalog: your training and the platform’s. “New training”: a title, then the content (PDF, Word, PowerPoint, Excel documents; audio; video up to 300 MB), an optional quiz and its passing score, a validity in months for a certification to renew. Publish when ready; “Withdraw” hides it without erasing completions.\n“Team”: assign by role (including people added later) or by person, with a due date. Each person appears with their status, score and certificate. “Record training taken elsewhere”: CPR given by an outside organization, for example (validity starts from that date). “Cancel” a completion recorded by mistake (reason logged).\nTraining › Team tracking: all staff and each assigned training, overdue or to renew.\nEmployees get an alert when assigned, three days before the due date, when overdue, and 30 days before a certification expires.',
      },
      team: {
        title: 'The team',
        body: 'Administration › Team › “Invite an employee”: they get an email and choose their own password.\nExternal professional (physiotherapist, occupational therapist…): invite them with this role, then “Assigned residents”; they only see those.\nChange a role; deactivate an account (their sessions close immediately).',
      },
      settings: {
        title: 'Residence settings',
        body: 'Administration › Categories: note categories.\nAdministration › Shifts: shift types (day, evening, night…).\nSchedule: place the team’s shifts, week by week.',
      },
      compliance: {
        title: 'Compliance and complaints',
        body: 'Administration › Audit log: who viewed or changed what.\nFull export of a resident’s file (Law 25) from their file.\nAdministration › Export: all of the residence’s data in an encrypted file, for example at the end of the contract. Its password is shown only once.\nAdministration › Messaging: view a conversation in case of a complaint, with a reason (logged).',
      },
      features: {
        title: 'The residence’s features',
        body: 'Administration › Features: what each role sees and can do, and exceptions for a person (also shown in Team).\nThese settings are part of the plan agreed with your residence: to change them, write to the platform administration. You’re notified by email of each change.\nChanging an employee’s role removes their exceptions.',
      },
      assistance: {
        title: 'Assistance access',
        body: 'Administration › Assistance: let the platform team view the residence to fix a problem.\nLimited time, read-only, messaging excluded; every page viewed is written to the log. Can be withdrawn at any time.',
      },
    },
    intervenant: {
      intro: 'You are an external professional: you only see the residents the manager assigned to you.',
      residents: {
        title: 'Your residents',
        body: 'Residents: each one’s file (room, emergency contact, special instructions) and health alerts (allergies, level of care, risks, diet).\nA resident is missing or no longer yours: ask the residence’s manager.',
      },
      notes: {
        title: 'Writing a note',
        body: 'Journal › “New note”, or from the resident’s file: always about one of your residents. The whole residence team reads it.\nYou can correct or cancel your note for 24 hours.',
      },
      appointments: {
        title: 'Appointments',
        body: 'Agenda: your residents’ appointments, view only.',
      },
    },
    superAdmin: {
      intro: 'You do everything platform administration does, and you also manage the administrators.',
      admins: {
        title: 'Administrators',
        body: 'Invite an administrator or a super administrator, change their role, deactivate them, reset their two-factor authentication. An administrator can do none of this.\nNever on your own account: there is always at least one super administrator. Appointing a second one avoids getting locked out.\nLast resort (last super administrator without their phone): npm run mfa:reset on the server.',
      },
    },
    admin: {
      intro: 'You manage residences and their managers, never a residence’s content.',
      residences: {
        title: 'Residences',
        body: 'Residences › “New residence”: name, type, time zone, and its manager (invited by email).\nA residence’s page: edit, suspend with a reason (sessions closed, data kept), reactivate.\nManagers: invite, promote an employee, resend the invitation, password link, reset two-factor authentication.',
      },
      features: {
        title: 'A residence’s features',
        body: 'A residence’s page › Features tab: what each role sees and can do. Hidden: the page disappears; View only: read without writing; Full: everything.\nStart with a plan (Complete, Essential, Nurse-kept journal), then adjust cell by cell: it becomes “Custom”. Modules are grouped (Handover and journal, Communication, Residents and care, Staff); “Hide everywhere” and “Default” set a whole row at once.\nThe residences dashboard shows each one’s plan and hidden modules.\nA setting never gives more than the role (“— (role)”); a module another one depends on is flagged before saving (no Journal, no Handover).\nExceptions for a person: a different level for one employee, with a reason; removed automatically if their role changes.\nNothing is deleted: turning a module back on brings its data back. Every change is logged and the manager gets an email; it applies within a minute.',
      },
      security: {
        title: 'Security',
        body: 'Locked accounts to unlock, refused sign-ins, suspicious events.\nEmail sending: check the setup with a test email.',
      },
      audit: {
        title: 'Platform log',
        body: 'All administrators’ actions; they also appear in the log of the residence concerned.',
      },
      requests: {
        title: 'Requests from residences',
        body: 'Requests menu: problems and suggestions sent by people in the residences. The badge counts requests with news; once read by one administrator, a request is read for all.\nReplying moves the request to “In progress” and notifies its author. “Close the request” when it’s settled; it reopens if the author writes again.\nOnly the author sees the request in their residence; the manager doesn’t.',
      },
      assistance: {
        title: 'Help a residence',
        body: 'Only if its manager grants you assistance access: “View (read-only)” on the dashboard.\nAn orange banner shows the rules; “End access” when you leave.',
      },
      usage: {
        title: 'Usage',
        body: 'Usage menu: all residences over 30 or 90 days, compared with the period before. Active employees, notes and logins day by day; adoption by role (seen this week, in the last 30 days, never logged in); use of each module by residence (“hidden”: module not offered).\nA residence’s page › Usage tab: the same figures for it alone.\nFigures only: no content or resident names.',
      },
      trainings: {
        title: 'Platform training',
        body: 'Platform › Training: a shared catalog. Training published here appears in every residence, which assigns it to its staff and keeps the results; residences can’t edit it. Same editor as in a residence: content, quiz, validity. The list shows how many residences assigned it and how many completions.',
      },
      documentation: {
        title: 'Documentation',
        body: 'Documentation menu: each step of the platform’s development, with its need, what was built, database migrations, pull requests and commits. Search (word, migration number, #PR), filter by area, direct link to a step to share. Written in French.',
      },
    },
  },
  tour: {
    progress: '{{n}} of {{total}}',
    next: 'Next',
    prev: 'Back',
    skip: 'Leave the tour',
    finish: 'Finish',
    dialog: 'Guided tour',
    offer: {
      title: 'First time here?',
      body: 'A 2-minute guided tour shows where everything is.',
      start: 'Start',
      later: 'Later',
    },
    steps: {
      welcome: { title: 'Welcome to Havria', body: 'Here is a short tour of the app. You can leave it at any time and start it again from the Help page.' },
      handoverTab: { title: 'The handover', body: 'Your starting point every shift: what happened since your last handover. The badge shows unread notes.' },
      handoverAck: { title: 'I’ve reviewed the handover', body: 'Once you have read it, confirm here. Priority instructions are confirmed one by one first.' },
      journalNew: { title: 'Write a note', body: 'Resident, category, what happened and what you did. The microphone lets you dictate the note.' },
      priority: { title: 'Priority instruction', body: 'When writing a note, check “Priority”: each employee will have to confirm it, and the team on shift gets a notification.' },
      followUps: { title: 'Follow-ups', body: 'Actions to take that come from notes. “I’ll take it” to take one, “Mark done” when it is settled.' },
      messages: { title: 'Messages', body: 'Private messages, groups, the team thread and management announcements to confirm.' },
      agenda: { title: 'Agenda and schedule', body: 'Residents’ appointments and your work shifts. On a phone: in the “More” menu.' },
      residents: { title: 'Residents', body: 'Each resident’s file: room, emergency contact, special instructions and their notes.' },
      residentsAssigned: { title: 'Your residents', body: 'The residents the manager assigned to you: their files, health alerts, notes and appointments.' },
      residentsSupervisor: { title: 'Manage residents', body: 'Add a resident, edit a file, read restricted notes and see statistics (trends by month or by year).' },
      admin: { title: 'Administration', body: 'Invite employees, set categories and shifts, read the audit log. On a phone: in the “More” menu.' },
      teamInvite: { title: 'Invite an employee', body: 'They get an email and choose their own password. Nobody else knows it.' },
      assistance: { title: 'Assistance access', body: 'In the Assistance tab, you can let the platform team view the residence, for a limited time and read-only.' },
      profile: { title: 'My profile', body: 'Your photo or avatar, your password, the language, notifications on this phone and two-factor authentication. On a phone: in “More”.' },
      help: { title: 'Need help?', body: 'The guides by role are here, and you can restart this tour whenever you like. Enjoy!' },
      platformWelcome: { title: 'Welcome to the platform', body: 'You manage residences and their managers. A residence’s content only opens with its manager’s consent.' },
      platformNew: { title: 'New residence', body: 'Name, type, time zone and its manager: she gets an email invitation, then builds her team.' },
      platformSecurity: { title: 'Security', body: 'Locked accounts, refused sign-ins, and the test email to check that invitations are sent.' },
      platformAudit: { title: 'Platform log', body: 'Every administrator action is written here, and in the log of the residence concerned.' },
      platformAdmins: { title: 'Administrators', body: 'The list of administrators. The super administrator invites them; each one sets up two-factor authentication at their first sign-in.' },
    },
  },
} satisfies Translation<typeof fr>;
