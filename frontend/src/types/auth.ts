export type UserRole = 'admin' | 'supervisor' | 'field_worker';

export interface UserSummary {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  role: UserRole;
  is_active: boolean;
  can_create_survey_drafts: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface TokenPairResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: UserSummary;
}

export interface SessionInfo {
  id: string;
  ip_address: string | null;
  user_agent: string | null;
  remember_me: boolean;
  expires_at: string;
  last_seen_at: string;
  created_at: string;
  is_current: boolean;
}
