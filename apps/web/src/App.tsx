import { lazy, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { createBrowserRouter, Link, Navigate, Outlet, RouterProvider, useLocation } from 'react-router';
import { useAuth, useUser } from './auth/session';
import { Layout } from './components/Layout';
import { PlatformLayout } from './components/PlatformLayout';
import { Loading } from './components/ui';
import { AdminMessagesPage } from './pages/AdminMessagesPage';
import { AdminPage } from './pages/AdminPage';
import { AccountPage } from './pages/AccountPage';
import { HelpPage } from './pages/HelpPage';
import { AgendaPage } from './pages/AgendaPage';
import { AssistancePage } from './pages/AssistancePage';
import { AuditPage } from './pages/AuditPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { FollowUpsPage } from './pages/FollowUpsPage';
import { HandoverPage } from './pages/HandoverPage';
import { IncidentDetailPage } from './pages/IncidentDetailPage';
import { IncidentsPage } from './pages/IncidentsPage';
import { MarPage } from './pages/MarPage';
import { JournalPage } from './pages/JournalPage';
import { LoginPage } from './pages/LoginPage';
import { MessagesPage } from './pages/MessagesPage';
import { NoteDetailPage } from './pages/NoteDetailPage';
import { ForgotPasswordPage, SetPasswordPage } from './pages/PasswordPages';
import { ResidentPage } from './pages/ResidentPage';
import { ResidentStatsPage } from './pages/ResidentStatsPage';
import { ResidentsPage } from './pages/ResidentsPage';
import { SchedulePage } from './pages/SchedulePage';
import { StatisticsPage } from './pages/StatisticsPage';
import { AbsencesPage } from './pages/AbsencesPage';
import { AbsenceSettingsPage } from './pages/AbsenceSettingsPage';
import { MyAbsencesPage } from './pages/MyAbsencesPage';
import { ShiftOffersPage } from './pages/ShiftOffersPage';
import { ShiftTypesPage } from './pages/ShiftTypesPage';
import { TeamPage } from './pages/TeamPage';
import { PresencePage } from './pages/PresencePage';
import { AnomaliesPage } from './pages/AnomaliesPage';
import { TimesheetDetailPage } from './pages/TimesheetDetailPage';
import { PresenceLayout, TimesheetsPage } from './pages/TimesheetsPage';
import { KioskPage } from './pages/KioskPage';
import { TimeClockPage } from './pages/TimeClockPage';
import { TimeClockSettingsPage } from './pages/TimeClockSettingsPage';
import { PlatformAdminsPage } from './pages/platform/PlatformAdminsPage';
import { PlatformAuditPage } from './pages/platform/PlatformAuditPage';
import { PlatformHomePage } from './pages/platform/PlatformHomePage';
import { FeatureGate, HomeRoute } from './components/FeatureGate';
import { PAGE_NEEDS } from './lib/access';
import { ResidenceFeaturesPage } from './pages/ResidenceFeaturesPage';
import { PlatformFeaturesPage } from './pages/platform/PlatformFeaturesPage';
import { PlatformAbsencesPage } from './pages/platform/PlatformAbsencesPage';
import { PlatformTrainingPage, PlatformTrainingsPage } from './pages/platform/PlatformTrainingsPage';
import { TrainingCatalogPage } from './pages/trainings/TrainingCatalogPage';
import { TrainingEditPage } from './pages/trainings/TrainingEditPage';
import { TrainingPage } from './pages/trainings/TrainingPage';
import { TrainingsPage } from './pages/trainings/TrainingsPage';
import { TrainingTeamPage } from './pages/trainings/TrainingTeamPage';
import { TrainingTrackingPage } from './pages/trainings/TrainingTrackingPage';
import { PlatformResidenceUsagePage } from './pages/platform/PlatformResidenceUsagePage';
import { PlatformUsagePage } from './pages/platform/PlatformUsagePage';

// Documentation du développement : chargée à part (son contenu est volumineux)
const PlatformDocsPage = lazy(() => import('./pages/platform/PlatformDocsPage'));
import { PlatformResidencePage } from './pages/platform/PlatformResidencePage';
import { PlatformSecurityPage } from './pages/platform/PlatformSecurityPage';

// Pages connectées : sans session, retour à la connexion (puis à la page demandée)
function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/connexion" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

// Pages d'une résidence : l'admin plateforme n'y entre qu'en accès d'assistance
// (il y apparaît alors comme « responsable », en lecture seule)
function RequireResidence() {
  return useUser().role === 'admin' ? <Navigate to="/plateforme" replace /> : <Outlet />;
}

// Administration de la plateforme (hors accès d'assistance)
function RequireAdmin() {
  return useUser().role === 'admin' ? <Outlet /> : <Navigate to="/" replace />;
}

// Pages réservées à la responsable (l'API refuse de toute façon les autres rôles)
function RequireResponsable() {
  return useUser().role === 'responsable' ? <Outlet /> : <NotFound />;
}

function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="py-16 text-center">
      <p className="mb-4 text-lg">{t('common.pageNotFound')}</p>
      <Link to="/" className="text-primary underline">{t('common.backToHandover')}</Link>
    </div>
  );
}

const router = createBrowserRouter([
  { path: '/connexion', element: <LoginPage /> },
  { path: '/mot-de-passe-oublie', element: <ForgotPasswordPage /> },
  { path: '/mot-de-passe', element: <SetPasswordPage /> },
  { path: '/borne', element: <KioskPage /> },   // tablette de pointage : sans compte
  {
    element: <RequireAuth />,
    children: [{
      element: <RequireAdmin />,
      children: [{
        path: 'plateforme',
        element: <PlatformLayout />,
        children: [
          { index: true, element: <PlatformHomePage /> },
          { path: 'residences/:id', element: <PlatformResidencePage /> },
          { path: 'residences/:id/fonctionnalites', element: <PlatformFeaturesPage /> },
          { path: 'residences/:id/absences', element: <PlatformAbsencesPage /> },
          { path: 'residences/:id/utilisation', element: <PlatformResidenceUsagePage /> },
          { path: 'utilisation', element: <PlatformUsagePage /> },
          { path: 'formations', element: <PlatformTrainingsPage /> },
          { path: 'formations/:id', element: <PlatformTrainingPage /> },
          { path: 'documentation', element: <Suspense fallback={<Loading />}><PlatformDocsPage /></Suspense> },
          { path: 'securite', element: <PlatformSecurityPage /> },
          { path: 'journal', element: <PlatformAuditPage /> },
          { path: 'administrateurs', element: <PlatformAdminsPage /> },
          { path: 'compte', element: <AccountPage /> },
          { path: 'aide', element: <HelpPage /> },
          { path: '*', element: <NotFound /> },
        ],
      }],
    }, {
      element: <RequireResidence />,
      children: [{
        element: <Layout />,
        children: [
          { index: true, element: <HomeRoute><HandoverPage /></HomeRoute> },
          { path: 'journal', element: <FeatureGate needs={PAGE_NEEDS['/journal']!}><JournalPage /></FeatureGate> },
          { path: 'notes/:id', element: <FeatureGate needs={PAGE_NEEDS['/journal']!}><NoteDetailPage /></FeatureGate> },
          { path: 'suivis', element: <FeatureGate needs={PAGE_NEEDS['/suivis']!}><FollowUpsPage /></FeatureGate> },
          { path: 'messages', element: <FeatureGate needs={PAGE_NEEDS['/messages']!}><MessagesPage /></FeatureGate> },
          { path: 'messages/:id', element: <FeatureGate needs={PAGE_NEEDS['/messages']!}><MessagesPage /></FeatureGate> },
          { path: 'agenda', element: <FeatureGate needs={PAGE_NEEDS['/agenda']!}><AgendaPage /></FeatureGate> },
          { path: 'horaires', element: <FeatureGate needs={PAGE_NEEDS['/horaires']!}><SchedulePage /></FeatureGate> },
          { path: 'horaires/mes-absences', element: <FeatureGate needs={[['absences']]}><MyAbsencesPage /></FeatureGate> },
          { path: 'horaires/quarts-offerts', element: <FeatureGate needs={[['absences']]}><ShiftOffersPage /></FeatureGate> },
          { path: 'pointage', element: <FeatureGate needs={PAGE_NEEDS['/pointage']!}><TimeClockPage /></FeatureGate> },
          { path: 'residents', element: <FeatureGate needs={PAGE_NEEDS['/residents']!}><ResidentsPage /></FeatureGate> },
          { path: 'residents/:id', element: <FeatureGate needs={PAGE_NEEDS['/residents']!}><ResidentPage /></FeatureGate> },
          { path: 'residents/:id/statistiques', element: <FeatureGate needs={[['stats']]}><ResidentStatsPage /></FeatureGate> },
          { path: 'medicaments', element: <FeatureGate needs={PAGE_NEEDS['/medicaments']!}><MarPage /></FeatureGate> },
          { path: 'incidents', element: <FeatureGate needs={PAGE_NEEDS['/incidents']!}><IncidentsPage /></FeatureGate> },
          { path: 'statistiques', element: <FeatureGate needs={[['stats']]}><StatisticsPage tab="residents" /></FeatureGate> },
          { path: 'statistiques/incidents', element: <FeatureGate needs={[['incidents']]}><StatisticsPage tab="incidents" /></FeatureGate> },
          { path: 'incidents/:id', element: <FeatureGate needs={PAGE_NEEDS['/incidents']!}><IncidentDetailPage /></FeatureGate> },
          { path: 'formations', element: <FeatureGate needs={PAGE_NEEDS['/formations']!}><TrainingsPage /></FeatureGate> },
          { path: 'formations/:id', element: <FeatureGate needs={PAGE_NEEDS['/formations']!}><TrainingPage /></FeatureGate> },
          { path: 'compte', element: <AccountPage /> },
          { path: 'aide', element: <HelpPage /> },
          {
            element: <RequireResponsable />,
            children: [
              {
                path: 'administration',
                element: <AdminPage />,
                children: [
                  { index: true, element: <Navigate to="equipe" replace /> },
                  { path: 'equipe', element: <TeamPage /> },
                  { path: 'categories', element: <FeatureGate needs={[['journal']]}><CategoriesPage /></FeatureGate> },
                  { path: 'quarts', element: <FeatureGate needs={[['schedule', 'full']]}><ShiftTypesPage /></FeatureGate> },
                  { path: 'absences', element: <FeatureGate needs={[['absences']]}><AbsenceSettingsPage /></FeatureGate> },
                  { path: 'pointage', element: <FeatureGate needs={[['timeclock', 'full']]}><TimeClockSettingsPage /></FeatureGate> },
                  { path: 'messagerie', element: <AdminMessagesPage /> },
                  { path: 'fonctionnalites', element: <ResidenceFeaturesPage /> },
                  { path: 'assistance', element: <AssistancePage /> },
                  { path: 'audit', element: <AuditPage /> },
                ],
              },
              {
                path: 'presences',
                element: <FeatureGate needs={PAGE_NEEDS['/presences']!}><PresenceLayout /></FeatureGate>,
                children: [
                  { index: true, element: <PresencePage /> },
                  { path: 'feuilles', element: <TimesheetsPage /> },
                  { path: 'feuilles/:userId', element: <TimesheetDetailPage /> },
                  { path: 'anomalies', element: <AnomaliesPage /> },
                ],
              },
              { path: 'equipe', element: <Navigate to="/administration/equipe" replace /> },
              { path: 'horaires/absences', element: <FeatureGate needs={[['absences']]}><AbsencesPage /></FeatureGate> },
              { path: 'formations/catalogue', element: <FeatureGate needs={[['trainings', 'full']]}><TrainingCatalogPage /></FeatureGate> },
              { path: 'formations/suivi', element: <FeatureGate needs={[['trainings', 'full']]}><TrainingTrackingPage /></FeatureGate> },
              { path: 'formations/:id/modifier', element: <FeatureGate needs={[['trainings', 'full']]}><TrainingEditPage /></FeatureGate> },
              { path: 'formations/:id/equipe', element: <FeatureGate needs={[['trainings', 'full']]}><TrainingTeamPage /></FeatureGate> },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      }],
    }],
  },
]);

// Changement de langue : toutes les pages sont redessinées dans la nouvelle
// langue (dates comprises) ; l'adresse, la session et les données restent
export default function App() {
  const { t, i18n } = useTranslation();
  // Titre de l'onglet dans la langue choisie
  useEffect(() => { document.title = t('common.appName'); }, [t]);
  return <RouterProvider key={i18n.language} router={router} />;
}
