import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { DashboardShell } from '@/layouts/DashboardShell';
import AdminAuditLogsPage from '@/pages/admin/AdminAuditLogsPage';
import AdminOverviewPage from '@/pages/admin/AdminOverviewPage';
import AdminSettingsPage from '@/pages/admin/AdminSettingsPage';
import AdminTeamsPage from '@/pages/admin/AdminTeamsPage';
import AdminUsersPage from '@/pages/admin/AdminUsersPage';
import AnalyticsPage from '@/pages/analytics/AnalyticsPage';
import ForgotPasswordPage from '@/pages/ForgotPasswordPage';
import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/pages/LoginPage';
import NotificationsPage from '@/pages/notifications/NotificationsPage';
import ProfilePage from '@/pages/ProfilePage';
import ReportsPage from '@/pages/reports/ReportsPage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import ResponseReviewPage from '@/pages/responses/ResponseReviewPage';
import SupervisorOverviewPage from '@/pages/supervisor/SupervisorOverviewPage';
import SupervisorTeamPage from '@/pages/supervisor/SupervisorTeamPage';
import SurveyStudioPage from '@/pages/surveys/SurveyStudioPage';
import SurveysListPage from '@/pages/surveys/SurveysListPage';
import TasksManagementPage from '@/pages/tasks/TasksManagementPage';
import LiveTrackingPage from '@/pages/tracking/LiveTrackingPage';
import ConductSurveyPage from '@/pages/worker/ConductSurveyPage';
import WorkerDraftsPage from '@/pages/worker/WorkerDraftsPage';
import WorkerOverviewPage from '@/pages/worker/WorkerOverviewPage';
import WorkerSubmissionsPage from '@/pages/worker/WorkerSubmissionsPage';
import WorkerTasksPage from '@/pages/worker/WorkerTasksPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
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
  );
}
