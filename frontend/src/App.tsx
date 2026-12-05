import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { SupportChatbot } from '@/components/SupportChatbot';
import { LanguageProvider } from '@/i18n/LanguageContext';
import { DashboardShell } from '@/layouts/DashboardShell';

const LandingPage = lazy(() => import('@/pages/LandingPage'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/pages/RegisterPage'));
const VerifyEmailPage = lazy(() => import('@/pages/VerifyEmailPage'));
const ForgotPasswordPage = lazy(() => import('@/pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'));
const ProfilePage = lazy(() => import('@/pages/ProfilePage'));

const AdminOverviewPage = lazy(() => import('@/pages/admin/AdminOverviewPage'));
const AdminUsersPage = lazy(() => import('@/pages/admin/AdminUsersPage'));
const AdminTeamsPage = lazy(() => import('@/pages/admin/AdminTeamsPage'));
const AdminAuditLogsPage = lazy(() => import('@/pages/admin/AdminAuditLogsPage'));
const AdminSettingsPage = lazy(() => import('@/pages/admin/AdminSettingsPage'));

const SurveysListPage = lazy(() => import('@/pages/surveys/SurveysListPage'));
const SurveyStudioPage = lazy(() => import('@/pages/surveys/SurveyStudioPage'));
const TasksManagementPage = lazy(() => import('@/pages/tasks/TasksManagementPage'));
const LiveTrackingPage = lazy(() => import('@/pages/tracking/LiveTrackingPage'));
const ResponseReviewPage = lazy(() => import('@/pages/responses/ResponseReviewPage'));
const AnalyticsPage = lazy(() => import('@/pages/analytics/AnalyticsPage'));
const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage'));
const NotificationsPage = lazy(() => import('@/pages/notifications/NotificationsPage'));

const SupervisorOverviewPage = lazy(() => import('@/pages/supervisor/SupervisorOverviewPage'));
const SupervisorTeamPage = lazy(() => import('@/pages/supervisor/SupervisorTeamPage'));

const WorkerOverviewPage = lazy(() => import('@/pages/worker/WorkerOverviewPage'));
const WorkerTasksPage = lazy(() => import('@/pages/worker/WorkerTasksPage'));
const ConductSurveyPage = lazy(() => import('@/pages/worker/ConductSurveyPage'));
const WorkerDraftsPage = lazy(() => import('@/pages/worker/WorkerDraftsPage'));
const WorkerSubmissionsPage = lazy(() => import('@/pages/worker/WorkerSubmissionsPage'));

function PageLoader() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center text-sm font-medium opacity-75">
      Loading view...
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <Suspense fallback={<PageLoader />}>
        <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Admin Portal */}
        <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
          <Route path="/admin" element={<DashboardShell role="admin" />}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<AdminOverviewPage />} />
            <Route path="surveys" element={<SurveysListPage />} />
            <Route path="surveys/:surveyId/studio" element={<SurveyStudioPage />} />
            <Route path="responses" element={<ResponseReviewPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="teams" element={<AdminTeamsPage />} />
            <Route path="tasks" element={<TasksManagementPage />} />
            <Route path="tracking" element={<LiveTrackingPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="audit-logs" element={<AdminAuditLogsPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
          </Route>
        </Route>

        {/* Supervisor Portal */}
        <Route element={<ProtectedRoute allowedRoles={['supervisor']} />}>
          <Route path="/supervisor" element={<DashboardShell role="supervisor" />}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<SupervisorOverviewPage />} />
            <Route path="surveys" element={<SurveysListPage />} />
            <Route path="surveys/:surveyId/studio" element={<SurveyStudioPage />} />
            <Route path="team" element={<SupervisorTeamPage />} />
            <Route path="tasks" element={<TasksManagementPage />} />
            <Route path="tracking" element={<LiveTrackingPage />} />
            <Route path="reviews" element={<ResponseReviewPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<ProfilePage />} />
          </Route>
        </Route>

        {/* Field Worker Portal */}
        <Route element={<ProtectedRoute allowedRoles={['field_worker']} />}>
          <Route path="/worker" element={<DashboardShell role="field_worker" />}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<WorkerOverviewPage />} />
            <Route path="tasks" element={<WorkerTasksPage />} />
            <Route path="tasks/:taskId/conduct" element={<ConductSurveyPage />} />
            <Route path="conduct" element={<ConductSurveyPage />} />
            <Route path="drafts" element={<WorkerDraftsPage />} />
            <Route path="submissions" element={<WorkerSubmissionsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <SupportChatbot />
    </LanguageProvider>
  );
}
