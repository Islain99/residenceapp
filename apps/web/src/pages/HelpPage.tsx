// Aide : guide d'utilisation par rôle (le sien par défaut, les autres
// consultables) et lancement de la visite guidée interactive.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Role } from '../api/types';
import { isPlatformRole, useAuth, useUser } from '../auth/session';
import { Button, Card, Chip, PageHeader } from '../components/ui';
import type helpFr from '../i18n/fr/help';
import { useAccess, type Need } from '../lib/access';
import { useStartTour } from '../lib/tour';

type Guides = typeof helpFr.guides;

// Sections de chaque guide, dans l'ordre de lecture
const SECTIONS: { [R in keyof Guides]: Exclude<keyof Guides[R], 'intro'>[] } = {
  prepose: ['handover', 'notes', 'followUps', 'messages', 'agenda', 'residents', 'medications', 'incidents', 'absences', 'trainings'],
  infirmiere: ['priority', 'corrections', 'residents', 'health', 'incidents', 'statistics', 'announcements'],
  responsable: ['security', 'absences', 'trainings', 'team', 'settings', 'features', 'compliance', 'assistance'],
  intervenant: ['residents', 'notes', 'appointments'],
  admin: ['residences', 'usage', 'trainings', 'features', 'requests', 'security', 'audit', 'assistance', 'documentation'],
  superAdmin: ['admins'],
};

// Ce que chaque rôle doit lire : l'infirmière fait tout ce que fait le
// préposé, la responsable tout ce que fait l'infirmière
const READS: Record<Role, (keyof Guides)[]> = {
  prepose: ['prepose'],
  infirmiere: ['infirmiere', 'prepose'],
  responsable: ['responsable', 'infirmiere', 'prepose'],
  intervenant: ['intervenant'],
  admin: ['admin'],
  super_admin: ['superAdmin', 'admin'],
};

// Sections d'un module (fonctionnalités activables) : masquées dans les guides
// de son propre rôle si le module l'est pour la personne
const SECTION_NEEDS: Record<string, Need[]> = {
  'prepose.handover': [['handover', 'full']],
  'prepose.notes': [['journal', 'full']],
  'prepose.followUps': [['followUps']],
  'prepose.messages': [['messaging', 'full']],
  'prepose.agenda': [['agenda'], ['schedule']],
  'prepose.residents': [['residents']],
  'prepose.medications': [['mar']],
  'prepose.incidents': [['incidents', 'full']],
  'prepose.absences': [['absences']],
  'prepose.trainings': [['trainings']],
  'intervenant.residents': [['residents']],
  'intervenant.notes': [['journal']],
  'intervenant.appointments': [['agenda']],
  'infirmiere.statistics': [['stats'], ['incidents']],
  'responsable.absences': [['absences']],
  'responsable.trainings': [['trainings', 'full']],
  'infirmiere.priority': [['priority', 'full']],
  'infirmiere.corrections': [['journal', 'full']],
  'infirmiere.residents': [['residents', 'full']],
  'infirmiere.announcements': [['announcements', 'full']],
  'infirmiere.health': [['health'], ['medications'], ['documents']],
  'infirmiere.incidents': [['incidents']],
};

const GENERAL = ['install', 'notifications', 'shared', 'privacy', 'contact', 'language'] as const;
const ROLES: Role[] = ['prepose', 'infirmiere', 'responsable', 'intervenant', 'admin', 'super_admin'];

// Corps de texte : une ligne = un point de liste
function Lines({ text }: { text: string }) {
  const lines = text.split('\n');
  if (lines.length === 1) return <p className="text-sm">{text}</p>;
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
      {lines.map((line) => <li key={line}>{line}</li>)}
    </ul>
  );
}

export function HelpPage() {
  const { t } = useTranslation();
  const user = useUser();
  const { assistance } = useAuth();
  const [role, setRole] = useState<Role>(user.role);
  const startTour = useStartTour();
  const { canAny } = useAccess();
  // Guides de son propre rôle : sans ce qui est masqué pour soi
  const shown = (guide: keyof Guides, section: string) =>
    role !== user.role || !SECTION_NEEDS[`${guide}.${section}`] || canAny(SECTION_NEEDS[`${guide}.${section}`]!);

  return (
    <>
      <PageHeader title={t('help.title')} subtitle={t('help.subtitle')} />

      {!assistance && (
        <Card className="mb-6 flex flex-col gap-3 border-primary p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">{t('help.tourHint')}</p>
          <Button variant="primary" onClick={startTour}>{t('help.startTour')}</Button>
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label={t('help.chooseRole')}>
        <span className="text-sm font-medium">{t('help.chooseRole')}</span>
        {ROLES.map((r) => <Chip key={r} active={role === r} onClick={() => setRole(r)}>{t(`help.roles.${r}`)}</Chip>)}
      </div>

      <div className="flex flex-col gap-6">
        {READS[role].map((guide, index) => (
          <section key={guide}>
            <h2 className="mb-1 text-xl font-bold">{t(`help.roles.${guide === 'superAdmin' ? 'super_admin' : guide}`)}</h2>
            <p className="mb-3 text-sm text-muted">{t(`help.guides.${guide}.intro`)}</p>
            <div className="grid gap-3 md:grid-cols-2">
              {SECTIONS[guide].filter((section) => shown(guide, String(section))).map((section) => (
                <Card key={String(section)} className="p-4">
                  <h3 className="mb-2 font-semibold">{t(`help.guides.${guide}.${String(section)}.title` as never)}</h3>
                  <Lines text={t(`help.guides.${guide}.${String(section)}.body` as never)} />
                </Card>
              ))}
            </div>
            {index === 0 && READS[role].length > 1 && <hr className="mt-6 border-line" />}
          </section>
        ))}

        <section>
          <h2 className="mb-3 text-xl font-bold">{t('help.general.title')}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {GENERAL.filter((key) => key !== 'contact' || !isPlatformRole(role)).map((key) => (
              <Card key={key} className="p-4">
                <h3 className="mb-2 font-semibold">{t(`help.general.${key}.title`)}</h3>
                <Lines text={t(`help.general.${key}.body`)} />
              </Card>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
