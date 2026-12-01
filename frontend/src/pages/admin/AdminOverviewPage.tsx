import { useQuery } from '@tanstack/react-query';
import { ClipboardList, ShieldAlert, Users, UsersRound } from 'lucide-react';
import { apiFetch } from '@/api/client';

interface AuditItem {
  id: number;
  actor_email: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  created_at: string;
}

interface AdminOverviewData {
  total_users: number;
  active_users: number;
  admins_count: number;
  supervisors_count: number;
  field_workers_count: number;
  active_teams_count: number;
  total_surveys: number;
  active_surveys: number;
  total_tasks: number;
  overdue_tasks: number;
  total_responses: number;
  flagged_responses: number;
  recent_audit_events: AuditItem[];
}

export default function AdminOverviewPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiFetch<AdminOverviewData>('/admin/overview'),
  });

  if (isLoading) {
    return <div className="text-sm opacity-75">Loading organization overview...</div>;
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-[#0B3048]/20 p-4 text-sm">
        Unable to load overview data right now.
      </div>
    );
  }

  const cards = [
    {
      label: 'Active Users',
      value: `${data.active_users} / ${data.total_users}`,
      sub: `${data.supervisors_count} Supervisors · ${data.field_workers_count} Field Workers`,
      icon: <Users className="h-5 w-5" />,
    },
    {
      label: 'Active Teams',
      value: String(data.active_teams_count),
      sub: 'Operational workforce units',
      icon: <UsersRound className="h-5 w-5" />,
    },
    {
      label: 'Active Surveys',
      value: `${data.active_surveys} / ${data.total_surveys}`,
      sub: `${data.total_responses} Total Responses`,
      icon: <ClipboardList className="h-5 w-5" />,
    },
    {
      label: 'Attention Required',
      value: String(data.overdue_tasks + data.flagged_responses),
      sub: `${data.overdue_tasks} Overdue Tasks · ${data.flagged_responses} Flagged`,
      icon: <ShieldAlert className="h-5 w-5" />,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Organization Overview</h1>
        <p className="text-sm opacity-75">
          Live operational summary across users, teams, surveys, and governance events.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-5 border border-[#F2F0E9]/15"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#F2F0E9]/70">
                {card.label}
              </span>
              <span className="text-[#B9F12F]">{card.icon}</span>
            </div>
            <p className="mt-3 text-3xl font-bold">{card.value}</p>
            <p className="mt-1 text-xs text-[#F2F0E9]/70">{card.sub}</p>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-6">
        <h2 className="text-lg font-bold">Recent Administrative Activity</h2>
        {data.recent_audit_events.length === 0 ? (
          <p className="mt-3 text-sm opacity-70">No recent audit events recorded yet.</p>
        ) : (
          <div className="mt-4 divide-y divide-[#0B3048]/10 dark:divide-[#F2F0E9]/10">
            {data.recent_audit_events.map((ev) => (
              <div key={ev.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-semibold">{ev.action}</span>
                  <span className="mx-2 opacity-50">•</span>
                  <span className="opacity-80">{ev.actor_email || 'System'}</span>
                </div>
                <span className="text-xs opacity-65">
                  {new Date(ev.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
