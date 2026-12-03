import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { apiFetch } from '@/api/client';
import ProfilePage from '@/pages/ProfilePage';

interface SystemSettingsPayload {
  location_update_interval_seconds: number;
  location_history_retention_days: number;
  audit_log_retention_days: number;
  allow_supervisor_team_edits: boolean;
  allow_supervisor_task_assignment: boolean;
  default_geofence_radius_meters: number;
  notification_digest_enabled: boolean;
  require_gps_for_field_surveys: boolean;
}

const DEFAULT_SETTINGS: SystemSettingsPayload = {
  location_update_interval_seconds: 20,
  location_history_retention_days: 90,
  audit_log_retention_days: 365,
  allow_supervisor_team_edits: true,
  allow_supervisor_task_assignment: false,
  default_geofence_radius_meters: 500,
  notification_digest_enabled: true,
  require_gps_for_field_surveys: false,
};

export default function AdminSettingsPage() {
  const { data } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => apiFetch<SystemSettingsPayload>('/admin/settings'),
  });

  const [form, setForm] = useState<SystemSettingsPayload>(DEFAULT_SETTINGS);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (data) setForm({ ...DEFAULT_SETTINGS, ...data });
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/admin/settings', { method: 'PATCH', body: JSON.stringify(form) }),
    onSuccess: () => setSavedMsg('System settings saved.'),
  });

  return (
    <div className="space-y-10">
      <section className="max-w-4xl rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-6 space-y-4">
        <div>
          <h1 className="text-2xl font-bold">System & Retention Settings</h1>
          <p className="text-sm opacity-75">
            Configure tracking intervals, data retention windows, and survey defaults.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">
              GPS Update Interval (Seconds)
            </label>
            <input
              type="number"
              min={5}
              max={300}
              value={form.location_update_interval_seconds}
              onChange={(e) =>
                setForm({ ...form, location_update_interval_seconds: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">
              Default Geofence Radius (Meters)
            </label>
            <input
              type="number"
              min={50}
              max={50000}
              value={form.default_geofence_radius_meters}
              onChange={(e) =>
                setForm({ ...form, default_geofence_radius_meters: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">
              Location History Retention (Days)
            </label>
            <input
              type="number"
              min={7}
              max={3650}
              value={form.location_history_retention_days}
              onChange={(e) =>
                setForm({ ...form, location_history_retention_days: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">
              Audit Log Retention (Days)
            </label>
            <input
              type="number"
              min={30}
              max={3650}
              value={form.audit_log_retention_days}
              onChange={(e) =>
                setForm({ ...form, audit_log_retention_days: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 text-sm pt-2">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.allow_supervisor_team_edits}
              onChange={(e) =>
                setForm({ ...form, allow_supervisor_team_edits: e.target.checked })
              }
              className="h-4 w-4 accent-[#B9F12F]"
            />
            Allow supervisor team edits
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.allow_supervisor_task_assignment}
              onChange={(e) =>
                setForm({ ...form, allow_supervisor_task_assignment: e.target.checked })
              }
              className="h-4 w-4 accent-[#B9F12F]"
            />
            Allow supervisors to assign field tasks
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.require_gps_for_field_surveys}
              onChange={(e) =>
                setForm({ ...form, require_gps_for_field_surveys: e.target.checked })
              }
              className="h-4 w-4 accent-[#B9F12F]"
            />
            Require GPS capture on submissions
          </label>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => saveMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-sm font-bold"
          >
            <Save className="h-4 w-4" />
            Save System Settings
          </button>
          {savedMsg && <span className="text-xs font-semibold">{savedMsg}</span>}
        </div>
      </section>

      <ProfilePage />
    </div>
  );
}
