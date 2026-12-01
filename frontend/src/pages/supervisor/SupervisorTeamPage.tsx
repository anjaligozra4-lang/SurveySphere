import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/api/client';

interface TeamSummary {
  id: string;
  name: string;
  description: string | null;
  member_count: number;
  is_active: boolean;
}

export default function SupervisorTeamPage() {
  const { data: teams = [], isLoading } = useQuery({
    queryKey: ['supervisor-teams'],
    queryFn: () => apiFetch<TeamSummary[]>('/teams'),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">My Assigned Teams</h1>
        <p className="text-sm opacity-75">Teams operating under your supervision.</p>
      </div>

      {isLoading ? (
        <p className="text-sm opacity-70">Loading teams...</p>
      ) : teams.length === 0 ? (
        <div className="rounded-2xl border border-[#0B3048]/15 p-8 text-center text-sm opacity-75">
          No teams assigned to your account yet.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {teams.map((t) => (
            <div
              key={t.id}
              className="rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-5"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-lg">{t.name}</h2>
                <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-3 py-0.5 text-xs font-bold">
                  {t.member_count} Workers
                </span>
              </div>
              {t.description && <p className="mt-2 text-xs opacity-75">{t.description}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
