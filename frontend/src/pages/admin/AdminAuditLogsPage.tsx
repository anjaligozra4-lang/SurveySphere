import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/api/client';

interface AuditLogEntry {
  id: number;
  actor_email: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  ip_address: string | null;
  created_at: string;
}

export default function AdminAuditLogsPage() {
  const [actionFilter, setActionFilter] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', actionFilter],
    queryFn: () => {
      const q = actionFilter.trim() ? `?action=${encodeURIComponent(actionFilter.trim())}` : '';
      return apiFetch<{ items: AuditLogEntry[]; total: number }>(`/admin/audit-logs${q}`);
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Audit Logs</h1>
          <p className="text-sm opacity-75">
            Immutable security, authentication, and administrative event history.
          </p>
        </div>
        <input
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          placeholder="Filter by action (e.g. auth.login)"
          className="rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm min-w-[240px]"
        />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#0B3048] text-[#F2F0E9] text-xs uppercase">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Resource</th>
              <th className="px-4 py-3">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0B3048]/10 dark:divide-[#F2F0E9]/10">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center opacity-70">
                  Loading audit logs...
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center opacity-70">
                  No audit records found.
                </td>
              </tr>
            ) : (
              data.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 text-xs">{new Date(item.created_at).toLocaleString()}</td>
                  <td className="px-4 py-3">{item.actor_email || 'System'}</td>
                  <td className="px-4 py-3 font-semibold">{item.action}</td>
                  <td className="px-4 py-3 text-xs">
                    {item.resource_type} {item.resource_id ? `(${item.resource_id})` : ''}
                  </td>
                  <td className="px-4 py-3 text-xs">{item.ip_address || '-'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
