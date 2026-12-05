import type { GeoJsonObject } from 'geojson';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type TaskStatus =
  | 'pending'
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'paused'
  | 'submitted'
  | 'under_review'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export interface TaskSummary {
  id: string;
  survey_id: string;
  survey_title: string;
  parent_campaign_id: string | null;
  parent_campaign_title: string | null;
  survey_version_id: string;
  assignment_group_id?: string | null;
  assignment_group_worker_ids?: string[];
  team_id: string | null;
  team_name: string | null;
  assigned_to_id: string | null;
  assigned_to_name: string | null;
  assigned_to_email?: string | null;
  location_id: string | null;
  location_name: string | null;
  location_state?: string | null;
  location_district?: string | null;
  location_constituency?: string | null;
  location_boundary_geojson?: GeoJsonObject | null;
  location_latitude: number | null;
  location_longitude: number | null;
  location_radius_meters: number | null;
  title: string;
  instructions: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  start_at?: string | null;
  assigned_at?: string | null;
  deadline: string | null;
  is_overdue: boolean;
  notification_status?: 'pending' | 'sent' | 'failed';
  notification_error?: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkerRecommendation {
  worker_id: string;
  full_name: string;
  email: string;
  active_task_count: number;
  distance_km: number | null;
  score: number;
  reasons: string[];
}

export interface SurveyResponseItem {
  id: string;
  idempotency_key: string;
  task_id: string;
  task_title: string | null;
  survey_version_id: string;
  worker_id: string;
  worker_name: string | null;
  status: string;
  submitted_at: string | null;
  duration_seconds: number | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
  gps_accuracy_meters?: number | null;
  location_verification_status?: string | null;
  location_verification_details?: Record<string, unknown> | null;
  is_offline_sync: boolean;
  quality_score: number | null;
  risk_level: string | null;
  answers: Array<{
    id: string;
    question_id: string;
    answer_text: string | null;
    answer_numeric: number | null;
    answer_json: unknown;
  }>;
  attachments: Array<{
    id: string;
    question_id: string | null;
    file_name: string;
    mime_type: string;
    file_size_bytes: number;
  }>;
  created_at: string;
  updated_at: string;
}
