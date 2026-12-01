import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckSquare, ClipboardList, UsersRound } from 'lucide-react';
import { apiFetch } from '@/api/client';
import type { SurveySummary } from '@/types/survey';
import type { TaskSummary } from '@/types/task';

export default function SupervisorOverviewPage() {
  const { data: tasks = [] } = useQuery({
    queryKey: ['supervisor-tasks'],
    queryFn: () => apiFetch<TaskSummary[]>('/tasks'),
  });
  const { data: surveys = [] } = useQuery({
    queryKey: ['supervisor-surveys'],
    queryFn: () => apiFetch<SurveySummary[]>('/surveys'),
  });
  const { data: teams = [] } = useQuery({
    queryKey: ['supervisor-teams'],
    queryFn: () => apiFetch<Array<{ id: string; member_count: number }>>('/teams'),
  });

  const activeTasks = tasks.filter((t) =>
    ['assigned', 'accepted', 'in_progress'].includes(t.status)
  ).length;
  const completedTasks = tasks.filter((t) => t.status === 'completed').length;
  const overdueTasks = tasks.filter((t) => t.is_overdue).length;
  const totalMembers = teams.reduce((acc, t) => acc + t.member_count, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Supervisor Overview</h1>
        <p className="text-sm opacity-75">
          Live operational view of your assigned teams, surveys, and field tasks.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          ['Assigned Surveys', String(surveys.length), <ClipboardList key="1" className="h-5 w-5" />],
          ['Team Workers', String(totalMembers), <UsersRound key="2" className="h-5 w-5" />],
          ['Active / Completed', `${activeTasks} / ${completedTasks}`, <CheckSquare key="3" className="h-5 w-5" />],
          ['Overdue Tasks', String(overdueTasks), <AlertTriangle key="4" className="h-5 w-5" />],
        ].map(([label, val, icon]) => (
          <div
            key={String(label)}
            className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-5 border border-[#F2F0E9]/15"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase font-semibold text-[#F2F0E9]/70">{label}</span>
              <span className="text-[#B9F12F]">{icon}</span>
            </div>
            <p className="mt-3 text-3xl font-bold">{val}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
