# SurveySphere Role-Based Feature & Permission Matrix

| Capability | Admin | Supervisor | Field Worker | Backend Scope Rule |
| :--- | :---: | :---: | :---: | :--- |
| Login / Logout / Refresh / Profile / Sessions | ✅ | ✅ | ✅ | Own account & sessions only |
| User CRUD, Activation, Role Assignment, Reset Access | ✅ | ❌ | ❌ | Admin only |
| Team Creation, Supervisor Assignment, Deactivation | ✅ | ❌ | ❌ | Admin only |
| Team Member Composition & Transfers | ✅ | Scoped | ❌ | Supervisor scoped to supervised teams |
| Draft Survey & Question Authoring / Bulk Import / AI | ✅ | Conditional | ❌ | Requires `can_create_survey_drafts=true` for Supervisors |
| Publish / Unpublish / Archive / Delete Surveys | ✅ | ❌ | ❌ | Admin only; published versions immutable |
| Task Creation, Assignment, Reassignment, Cancellation | ✅ | Scoped | ❌ | Supervisor scoped to assigned surveys/teams |
| Smart Worker Assignment Recommendations | ✅ | Scoped | ❌ | Advisory only; requires human confirmation |
| Accept, Start, Submit Tasks & Request Assistance | ❌ | ❌ | ✅ | Assigned worker only; validated transitions |
| Draft, Offline Sync & Submit Survey Responses | ❌ | ❌ | ✅ | Idempotent `idempotency_key` enforced |
| View & Review Responses / Approve / Reject / Corrections | ✅ | Scoped | Own view | Supervisor scoped to assigned surveys/teams |
| Start / Stop Consent-Based Location Tracking | ❌ | ❌ | ✅ | Explicit consent timestamp required |
| View Live Tracking Map & Worker History | ✅ | Scoped | ❌ | Supervisor sees assigned team workers only |
| Analytics & CSV / Excel / PDF Report Exports | ✅ (Org) | Scoped (Team) | Own stats | Backend filters queries by role scope |
| Audit Logs & System Settings | ✅ | ❌ | ❌ | Admin only |
