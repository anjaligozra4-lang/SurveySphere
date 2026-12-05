export type QuestionType =
  | 'short_text'
  | 'long_text'
  | 'multiple_choice'
  | 'checkboxes'
  | 'dropdown'
  | 'yes_no'
  | 'numerical'
  | 'rating_scale'
  | 'likert_scale'
  | 'date'
  | 'time'
  | 'email'
  | 'phone'
  | 'file_upload'
  | 'image_upload'
  | 'gps_location';

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  short_text: 'Short Text',
  long_text: 'Long Text',
  multiple_choice: 'Multiple Choice',
  checkboxes: 'Checkboxes',
  dropdown: 'Dropdown',
  yes_no: 'Yes / No',
  numerical: 'Numerical Input',
  rating_scale: 'Rating Scale',
  likert_scale: 'Likert Scale',
  date: 'Date',
  time: 'Time',
  email: 'Email',
  phone: 'Phone Number',
  file_upload: 'File Upload',
  image_upload: 'Image Upload',
  gps_location: 'GPS Location',
};

export interface QuestionOption {
  id?: string;
  label: string;
  value: string;
  order_index: number;
}

export interface QuestionCondition {
  id?: string;
  source_question_id: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'in';
  expected_value_json: unknown;
  action: 'show' | 'hide' | 'skip_to';
}

export interface SurveyQuestion {
  id: string;
  version_id: string;
  section_id: string | null;
  question_type: QuestionType;
  text: string;
  help_text: string | null;
  is_required: boolean;
  validation_rules_json: Record<string, unknown> | null;
  order_index: number;
  options: QuestionOption[];
  conditions: QuestionCondition[];
}

export interface SurveySection {
  id: string;
  version_id: string;
  title: string;
  description: string | null;
  order_index: number;
}

export interface SurveyVersion {
  id: string;
  survey_id: string;
  version_number: number;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  sections: SurveySection[];
  questions: SurveyQuestion[];
}

export interface SurveyLocation {
  id?: string;
  name: string;
  address?: string | null;
  latitude: number;
  longitude: number;
  radius_meters: number;
}

export interface SurveySummary {
  id: string;
  title: string;
  description: string | null;
  category_id: string | null;
  category_name: string | null;
  parent_survey_id: string | null;
  parent_survey_title: string | null;
  target_audience: string | null;
  objective: string | null;
  instructions: string | null;
  status: 'draft' | 'published' | 'archived';
  start_date: string | null;
  end_date: string | null;
  response_target: number | null;
  latest_version_number: number;
  published_version_id: string | null;
  draft_version_id: string | null;
  assigned_supervisors: Array<{ id: string; full_name: string }>;
  locations: SurveyLocation[];
  created_at: string;
  updated_at: string;
}

export interface SurveyDetail extends SurveySummary {
  versions: SurveyVersion[];
}

export interface ImportedQuestionCandidate {
  row_number: number;
  text: string;
  question_type: QuestionType;
  options: string[];
  is_required: boolean;
  help_text: string | null;
  section_title: string | null;
  is_duplicate: boolean;
  validation_errors: string[];
}

export interface BulkImportPreviewResponse {
  file_name: string;
  total_extracted: number;
  valid_count: number;
  duplicate_count: number;
  error_count: number;
  candidates: ImportedQuestionCandidate[];
}

export interface QuestionTemplate {
  id: string;
  title: string;
  category: string | null;
  question_type: QuestionType;
  template_json: Record<string, unknown>;
  is_shared: boolean;
  created_at: string;
}
