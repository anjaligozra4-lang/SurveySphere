import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { DashboardShell } from '@/layouts/DashboardShell';
import AdminAuditLogsPage from '@/pages/admin/AdminAuditLogsPage';
import AdminOverviewPage from '@/pages/admin/AdminOverviewPage';
import AdminSettingsPage from '@/pages/admin/AdminSettingsPage';
import AdminTeamsPage from '@/pages/admin/AdminTeamsPage';
import AdminUsersPage from '@/pages/admin/AdminUsersPage';
import ForgotPasswordPage from '@/pages/ForgotPasswordPage';
import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/pages/LoginPage';
import ProfilePage from '@/pages/ProfilePage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import SurveyStudioPage from '@/pages/surveys/SurveyStudioPage';
import SurveysListPage from '@/pages/surveys/SurveysListPage';

function SectionNotice({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 bg-[#F2F0E9] dark:bg-[#0B3048] p-6">
      <span className="inline-block rounded-full bg-[#B9F12F] text-[#0B3048] px-3 py-0.5 text-xs font-bold">
        Module Ready in Upcoming Phase
      </span>
      <h1 className="mt-3 text-2xl font-bold">{title}</h1>
      <p className="mt-1.5 text-sm opacity-75">{description}</p>
    </div>
  );
}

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
          <Route path="responses" element={<SectionNotice title="Responses" description="Inspect and verify field submissions." />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="teams" element={<AdminTeamsPage />} />
          <Route path="tasks" element={<SectionNotice title="Tasks" description="Dispatch and monitor survey collection tasks." />} />
          <Route path="tracking" element={<SectionNotice title="Live Tracking" description="Monitor active consent-based worker locations." />} />
          <Route path="analytics" element={<SectionNotice title="Analytics" description="Real-time survey completion and quality analytics." />} />
          <Route path="reports" element={<SectionNotice title="Reports" description="Export filtered CSV, Excel, and PDF reports." />} />
          <Route path="audit-logs" element={<AdminAuditLogsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
        </Route>
      </Route>

      {/* Supervisor Portal */}
      <Route element={<ProtectedRoute allowedRoles={['supervisor']} />}>
        <Route path="/supervisor" element={<DashboardShell role="supervisor" />}>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<SectionNotice title="Supervisor Overview" description="Team workload, deadlines, and quality alerts." />} />
          <Route path="surveys" element={<SurveysListPage />} />
          <Route path="surveys/:surveyId/studio" element={<SurveyStudioPage />} />
          <Route path="team" element={<SectionNotice title="My Team" description="Coordinate assigned field workers and capacity." />} />
          <Route path="tasks" element={<SectionNotice title="Tasks" description="Assign and rebalance team survey tasks." />} />
          <Route path="tracking" element={<SectionNotice title="Live Tracking" description="Monitor active tracking sessions in your team." />} />
          <Route path="reviews" element={<SectionNotice title="Response Review" description="Approve, reject, or request corrections." />} />
          <Route path="reports" element={<SectionNotice title="Team Reports" description="Generate and export team-level reports." />} />
          <Route path="settings" element={<ProfilePage />} />
        </Route>
      </Route>

      {/* Field Worker Portal */}
      <Route element={<ProtectedRoute allowedRoles={['field_worker']} />}>
        <Route path="/worker" element={<DashboardShell role="field_worker" />}>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<SectionNotice title="Field Worker Overview" description="Today's tasks, sync status, and personal stats." />} />
          <Route path="tasks" element={<SectionNotice title="My Tasks" description="Accept, start, and complete assigned survey tasks." />} />
          <Route path="conduct" element={<SectionNotice title="Conduct Survey" description="Collect survey responses online or offline." />} />
          <Route path="drafts" element={<SectionNotice title="Draft Responses" description="Resume saved survey drafts and sync queue." />} />
          <Route path="submissions" element={<SectionNotice title="Submission History" description="Track submitted responses and correction requests." />} />
          <Route path="notifications" element={<SectionNotice title="Notifications" description="Task alerts, review updates, and messages." />} />
          <Route path="profile" element={<ProfilePage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
