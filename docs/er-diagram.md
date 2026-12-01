# SurveySphere Database ER Diagram

```mermaid
erDiagram
    roles ||--o{ role_permissions : has
    permissions ||--o{ role_permissions : granted_to
    roles ||--o{ users : assigned_to
    users ||--o{ user_sessions : owns
    user_sessions ||--o{ refresh_tokens : issues
    users ||--o{ password_reset_tokens : requests
    users ||--o{ audit_logs : logs

    teams ||--o{ team_members : includes
    users ||--o{ team_members : member_of
    users ||--o{ teams : supervises

    survey_categories ||--o{ surveys : categorizes
    surveys ||--o{ survey_versions : versions
    survey_versions ||--o{ survey_sections : contains
    survey_versions ||--o{ questions : defines
    survey_sections ||--o{ questions : groups
    questions ||--o{ question_options : offers
    questions ||--o{ question_conditions : controls
    surveys ||--o{ survey_locations : targets
    surveys ||--o{ survey_assignments : assigned_to

    surveys ||--o{ tasks : creates
    survey_versions ||--o{ tasks : uses
    teams ||--o{ tasks : assigned_to
    users ||--o{ tasks : worker_assigned
    survey_locations ||--o{ tasks : located_at
    tasks ||--o{ task_history : tracks

    tasks ||--o{ survey_responses : collects
    survey_versions ||--o{ survey_responses : answered_against
    users ||--o{ survey_responses : submitted_by
    survey_responses ||--o{ response_answers : stores
    survey_responses ||--o{ attachments : attaches
    survey_responses ||--o{ quality_flags : flags
    survey_responses ||--o{ response_reviews : reviews

    users ||--o{ tracking_sessions : starts
    tasks ||--o{ tracking_sessions : tracks_for
    tracking_sessions ||--o{ location_updates : records
    tracking_sessions ||--o{ geofence_events : triggers
    users ||--o{ notifications : receives
    users ||--|| notification_preferences : configures
```
