import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Eye,
  FileUp,
  Globe,
  GripVertical,
  History,
  Layers,
  Lock,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  MotionPage,
  StatusPill,
} from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';
import { BulkImportModal } from '@/features/surveys/BulkImportModal';
import { SmartQuestionsPanel } from '@/features/surveys/SmartQuestionsPanel';
import { SurveyPreviewPanel } from '@/features/surveys/SurveyPreviewPanel';
import {
  QUESTION_TYPE_LABELS,
  type QuestionCondition,
  type QuestionType,
  type SurveyDetail,
  type SurveyQuestion,
} from '@/types/survey';

const OPTION_TYPES: QuestionType[] = [
  'multiple_choice',
  'checkboxes',
  'dropdown',
  'likert_scale',
];

function SortableQuestionCard({
  question,
  index,
  editable,
  selected,
  onSelect,
  onDuplicate,
  onRequestDelete,
}: {
  question: SurveyQuestion;
  index: number;
  editable: boolean;
  selected: boolean;
  onSelect: (q: SurveyQuestion) => void;
  onDuplicate: (id: string) => void;
  onRequestDelete: (q: SurveyQuestion) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: question.id,
    disabled: !editable,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={() => onSelect(question)}
      className={`cursor-pointer rounded-2xl border p-4 flex items-start gap-3 transition-all ${
        selected
          ? 'border-[var(--ss-accent)] bg-[var(--ss-accent-soft)] shadow-sm'
          : 'border-[var(--ss-border)] bg-[var(--ss-bg-surface)] hover:border-[var(--ss-accent)]/60'
      }`}
    >
      {editable && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          aria-label="Drag to reorder"
          className="mt-1 cursor-grab opacity-60 hover:opacity-100 shrink-0"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold font-mono bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] px-2 py-0.5 rounded">
            Q{index + 1}
          </span>
          <span className="text-xs font-semibold text-[var(--ss-text-muted)]">
            {QUESTION_TYPE_LABELS[question.question_type]}
          </span>
          {question.is_required && <StatusPill status="live" label="Required" />}
          {question.conditions.length > 0 && (
            <StatusPill status="stale" label={`${question.conditions.length} Rule`} />
          )}
        </div>
        <p className="mt-1.5 font-semibold text-sm">{question.text}</p>
        {question.help_text && (
          <p className="mt-0.5 text-xs text-[var(--ss-text-muted)]">{question.help_text}</p>
        )}
        {question.options.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {question.options.map((o, idx) => (
              <span
                key={o.id ?? idx}
                className="text-[11px] rounded-full border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2.5 py-0.5"
              >
                {o.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {editable && (
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="Duplicate question"
            aria-label="Duplicate question"
            onClick={() => onDuplicate(question.id)}
            className="p-1.5 rounded-lg hover:bg-[var(--ss-bg-page)]"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Delete question"
            aria-label="Delete question"
            onClick={() => onRequestDelete(question)}
            className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function SurveyStudioPage() {
  const { surveyId } = useParams<{ surveyId: string }>();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const sensors = useSensors(useSensor(PointerSensor));

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'inspector' | 'preview' | 'ai'>('inspector');
  const [mobilePane, setMobilePane] = useState<'palette' | 'editor' | 'inspector'>('editor');
  const [showImport, setShowImport] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SurveyQuestion | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Survey metadata state (debounced autosave supported)
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [responseTarget, setResponseTarget] = useState('');
  const hydratedRef = useRef(false);

  // New Question composer
  const [qText, setQText] = useState('');
  const [qType, setQType] = useState<QuestionType>('short_text');
  const [qHelp, setQHelp] = useState('');
  const [qRequired, setQRequired] = useState(false);
  const [qOptionsRaw, setQOptionsRaw] = useState('');
  const [qCondSourceId, setQCondSourceId] = useState('');
  const [qCondValue, setQCondValue] = useState('');
  const [qSectionId, setQSectionId] = useState('');

  // Selected Question Inspector state
  const [editText, setEditText] = useState('');
  const [editType, setEditType] = useState<QuestionType>('short_text');
  const [editHelp, setEditHelp] = useState('');
  const [editRequired, setEditRequired] = useState(false);
  const [editSectionId, setEditSectionId] = useState('');
  const [editOptionsRaw, setEditOptionsRaw] = useState('');
  const [editCondSourceId, setEditCondSourceId] = useState('');
  const [editCondOp, setEditCondOp] = useState<QuestionCondition['operator']>('equals');
  const [editCondValue, setEditCondValue] = useState('');
  const [editCondAction, setEditCondAction] = useState<QuestionCondition['action']>('show');

  // Section composer
  const [newSectionTitle, setNewSectionTitle] = useState('');

  const { data: survey, isLoading } = useQuery({
    queryKey: ['survey-detail', surveyId],
    enabled: Boolean(surveyId),
    queryFn: () => apiFetch<SurveyDetail>(`/surveys/${surveyId}`),
  });

  useEffect(() => {
    if (survey) {
      setTitle(survey.title);
      setInstructions(survey.instructions ?? '');
      setResponseTarget(survey.response_target ? String(survey.response_target) : '');
      hydratedRef.current = true;
      if (!selectedVersionId && survey.versions.length > 0) {
        const draft = survey.versions.find((v) => !v.is_published);
        setSelectedVersionId(draft ? draft.id : survey.versions[0].id);
      }
    }
  }, [survey, selectedVersionId]);

  const activeVersion =
    survey?.versions.find((v) => v.id === selectedVersionId) ?? survey?.versions[0];
  const isEditable = Boolean(activeVersion && !activeVersion.is_published);
  const isAdmin = user?.role === 'admin';
  const backPath = isAdmin ? '/admin/surveys' : '/supervisor/surveys';

  const selectedQuestion = useMemo(
    () =>
      activeVersion?.questions.find((q) => q.id === selectedQuestionId) ??
      activeVersion?.questions[0] ??
      null,
    [activeVersion, selectedQuestionId]
  );

  useEffect(() => {
    if (!selectedQuestion) return;
    setSelectedQuestionId(selectedQuestion.id);
    setEditText(selectedQuestion.text);
    setEditType(selectedQuestion.question_type);
    setEditHelp(selectedQuestion.help_text ?? '');
    setEditRequired(selectedQuestion.is_required);
    setEditSectionId(selectedQuestion.section_id ?? '');
    setEditOptionsRaw(selectedQuestion.options.map((o) => o.label).join('\n'));
    const firstCond = selectedQuestion.conditions[0];
    if (firstCond) {
      setEditCondSourceId(firstCond.source_question_id);
      setEditCondOp(firstCond.operator);
      setEditCondValue(
        typeof firstCond.expected_value_json === 'string'
          ? firstCond.expected_value_json
          : JSON.stringify(firstCond.expected_value_json ?? '')
      );
      setEditCondAction(firstCond.action);
    } else {
      setEditCondSourceId('');
      setEditCondOp('equals');
      setEditCondValue('');
      setEditCondAction('show');
    }
  }, [selectedQuestion]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['survey-detail', surveyId] });
    queryClient.invalidateQueries({ queryKey: ['surveys'] });
  };

  const saveMeta = useMutation({
    mutationFn: () =>
      apiFetch(`/surveys/${surveyId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title,
          instructions: instructions || null,
          response_target: responseTarget ? Number(responseTarget) : null,
        }),
      }),
    onMutate: () => setAutosaveState('saving'),
    onSuccess: () => {
      setAutosaveState('saved');
      setFeedback('Draft metadata saved.');
      invalidate();
    },
    onError: (err) => {
      setAutosaveState('idle');
      setErrorMsg(err instanceof ApiError ? err.message : 'Save failed');
    },
  });

  // Debounced autosave for editable draft metadata
  useEffect(() => {
    if (!hydratedRef.current || !survey || !isEditable) return;
    const targetNum = responseTarget ? Number(responseTarget) : null;
    const unchanged =
      title === survey.title &&
      (instructions || '') === (survey.instructions ?? '') &&
      targetNum === (survey.response_target ?? null);
    if (unchanged || !title.trim()) return;

    setAutosaveState('saving');
    const timer = window.setTimeout(() => {
      void apiFetch(`/surveys/${surveyId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim(),
          instructions: instructions || null,
          response_target: targetNum,
        }),
      })
        .then(() => {
          setAutosaveState('saved');
          invalidate();
        })
        .catch(() => setAutosaveState('idle'));
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [title, instructions, responseTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  const addSection = useMutation({
    mutationFn: () =>
      apiFetch(`/surveys/versions/${activeVersion?.id}/sections`, {
        method: 'POST',
        body: JSON.stringify({
          title: newSectionTitle,
          order_index: activeVersion?.sections.length ?? 0,
        }),
      }),
    onSuccess: () => {
      setNewSectionTitle('');
      invalidate();
    },
  });

  const addQuestion = useMutation({
    mutationFn: () => {
      const options = OPTION_TYPES.includes(qType)
        ? qOptionsRaw
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((label, idx) => ({
              label,
              value: label.toLowerCase().replace(/\s+/g, '_'),
              order_index: idx,
            }))
        : [];

      const conditions =
        qCondSourceId && qCondValue.trim()
          ? [
              {
                source_question_id: qCondSourceId,
                operator: 'equals',
                expected_value_json: qCondValue.trim(),
                action: 'show',
              },
            ]
          : [];

      return apiFetch<SurveyQuestion>(`/surveys/versions/${activeVersion?.id}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          section_id: qSectionId || null,
          question_type: qType,
          text: qText,
          help_text: qHelp || null,
          is_required: qRequired,
          order_index: activeVersion?.questions.length ?? 0,
          options,
          conditions,
        }),
      });
    },
    onSuccess: (created) => {
      setQText('');
      setQHelp('');
      setQOptionsRaw('');
      setQCondSourceId('');
      setQCondValue('');
      setSelectedQuestionId(created.id);
      setFeedback('Question added to draft.');
      setErrorMsg(null);
      invalidate();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to add question'),
  });

  const updateQuestion = useMutation({
    mutationFn: () => {
      if (!selectedQuestion) throw new Error('No question selected');
      const options = OPTION_TYPES.includes(editType)
        ? editOptionsRaw
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((label, idx) => ({
              label,
              value: label.toLowerCase().replace(/\s+/g, '_'),
              order_index: idx,
            }))
        : [];

      const conditions =
        editCondSourceId && editCondValue.trim()
          ? [
              {
                source_question_id: editCondSourceId,
                operator: editCondOp,
                expected_value_json: editCondValue.trim(),
                action: editCondAction,
              },
            ]
          : [];

      return apiFetch(`/surveys/questions/${selectedQuestion.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          section_id: editSectionId || null,
          question_type: editType,
          text: editText.trim(),
          help_text: editHelp.trim() || null,
          is_required: editRequired,
          order_index: selectedQuestion.order_index,
          options,
          conditions,
        }),
      });
    },
    onSuccess: () => {
      setFeedback('Question settings updated.');
      setErrorMsg(null);
      invalidate();
    },
    onError: (err) =>
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to update question'),
  });

  const reorderMutation = useMutation({
    mutationFn: (questionIds: string[]) =>
      apiFetch(`/surveys/versions/${activeVersion?.id}/questions/reorder`, {
        method: 'POST',
        body: JSON.stringify({ question_ids: questionIds }),
      }),
    onSuccess: () => invalidate(),
  });

  const duplicateQuestion = useMutation({
    mutationFn: (id: string) => apiFetch(`/surveys/questions/${id}/duplicate`, { method: 'POST' }),
    onSuccess: () => invalidate(),
  });

  const deleteQuestion = useMutation({
    mutationFn: (id: string) => apiFetch(`/surveys/questions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeleteTarget(null);
      setSelectedQuestionId(null);
      setFeedback('Question removed from draft.');
      invalidate();
    },
  });

  const createDraftVersion = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string }>(`/surveys/${surveyId}/versions/draft`, { method: 'POST' }),
    onSuccess: (ver) => {
      setSelectedVersionId(ver.id);
      setFeedback('New draft version created cleanly without affecting historical responses.');
      invalidate();
    },
  });

  const publishSurvey = useMutation({
    mutationFn: () => apiFetch(`/surveys/${surveyId}/publish`, { method: 'POST' }),
    onSuccess: () => {
      setConfirmPublishOpen(false);
      setFeedback('Survey published and version locked.');
      invalidate();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Publish failed'),
  });

  const handleDragEnd = (event: DragEndEvent) => {
    if (!activeVersion || !isEditable) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = activeVersion.questions.findIndex((q) => q.id === active.id);
    const newIdx = activeVersion.questions.findIndex((q) => q.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    const reordered = arrayMove(activeVersion.questions, oldIdx, newIdx);
    reorderMutation.mutate(reordered.map((q) => q.id));
  };

  if (isLoading || !survey || !activeVersion) {
    return (
      <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-6 text-sm text-[var(--ss-text-muted)]">
        Loading Survey Studio...
      </div>
    );
  }

  return (
    <MotionPage className="space-y-5">
      {/* Studio Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={backPath}
            aria-label="Back to Surveys"
            className="p-2 rounded-xl border border-[var(--ss-border)] hover:border-[var(--ss-accent)] shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold font-display truncate">{survey.title}</h1>
              <StatusPill
                status={activeVersion.is_published ? 'published' : 'draft'}
                label={`v${activeVersion.version_number} · ${
                  activeVersion.is_published ? 'Published (Locked)' : 'Draft'
                }`}
              />
              {isEditable && autosaveState !== 'idle' && (
                <span className="text-[11px] text-[var(--ss-text-muted)] font-mono">
                  {autosaveState === 'saving' ? 'Autosaving...' : 'Saved'}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--ss-text-muted)] mt-0.5">
              3-Panel Builder · {activeVersion.questions.length} questions ·{' '}
              {activeVersion.sections.length} sections
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeVersion.is_published && (
            <button
              type="button"
              onClick={() => createDraftVersion.mutate()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-3.5 py-2 text-xs font-bold"
            >
              <Plus className="h-3.5 w-3.5" />
              New Draft Version
            </button>
          )}

          {isEditable && (
            <>
              <button
                type="button"
                onClick={() => setShowImport(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 text-xs font-semibold hover:border-[var(--ss-accent)]"
              >
                <FileUp className="h-3.5 w-3.5" />
                Bulk Import
              </button>
              <button
                type="button"
                onClick={() => {
                  setRightTab('ai');
                  setMobilePane('inspector');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ss-accent)]/40 bg-[var(--ss-accent-soft)] px-3 py-2 text-xs font-bold text-[var(--ss-text-primary)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--ss-accent)]" />
                AI Smart Questions
              </button>
            </>
          )}

          {isAdmin && isEditable && (
            <button
              type="button"
              onClick={() => setConfirmPublishOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 text-xs font-bold shadow-sm"
            >
              <Globe className="h-3.5 w-3.5" />
              Publish Version
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-2.5 text-sm font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-75"
          >
            Dismiss
          </button>
        </div>
      )}
      {errorMsg && <ErrorBanner message={errorMsg} />}

      {!isEditable && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs flex items-center gap-2">
          <Lock className="h-4 w-4 text-amber-500 shrink-0" />
          <span>
            This published version is immutable to preserve collected response integrity. Click New Draft Version above to make changes.
          </span>
        </div>
      )}

      {/* Mobile / Tablet Pane Switcher (< xl) */}
      <div className="xl:hidden grid grid-cols-3 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-1 gap-1 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setMobilePane('palette')}
          className={`rounded-lg py-2 px-2 transition-colors ${
            mobilePane === 'palette'
              ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
              : 'text-[var(--ss-text-muted)]'
          }`}
        >
          Structure
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('editor')}
          className={`rounded-lg py-2 px-2 transition-colors ${
            mobilePane === 'editor'
              ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
              : 'text-[var(--ss-text-muted)]'
          }`}
        >
          Form Canvas
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('inspector')}
          className={`rounded-lg py-2 px-2 transition-colors ${
            mobilePane === 'inspector'
              ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
              : 'text-[var(--ss-text-muted)]'
          }`}
        >
          Inspector &amp; AI
        </button>
      </div>

      {/* Responsive 3-Panel Studio Grid */}
      <div className="grid xl:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL: Question Type Palette, Sections & Version History */}
        <aside
          className={`xl:col-span-3 space-y-4 ${
            mobilePane === 'palette' ? 'block' : 'hidden xl:block'
          }`}
        >
          <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-muted)] flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-[var(--ss-accent)]" />
              Question Types Palette
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  disabled={!isEditable}
                  onClick={() => {
                    setQType(k as QuestionType);
                    setMobilePane('editor');
                    document.getElementById('new-question-text')?.focus();
                  }}
                  className="text-left rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2.5 py-1.5 text-[11px] font-medium hover:border-[var(--ss-accent)] disabled:opacity-50 truncate"
                >
                  + {label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-muted)]">
              Sections ({activeVersion.sections.length})
            </h2>
            {activeVersion.sections.length === 0 ? (
              <p className="text-xs text-[var(--ss-text-muted)]">No sections added yet.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {activeVersion.sections.map((sec, idx) => (
                  <li
                    key={sec.id}
                    className="rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium truncate">
                      {idx + 1}. {sec.title}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {isEditable && (
              <div className="flex gap-1.5">
                <input
                  value={newSectionTitle}
                  onChange={(e) => setNewSectionTitle(e.target.value)}
                  placeholder="Section title..."
                  className="min-w-0 flex-1 rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={!newSectionTitle.trim()}
                  onClick={() => addSection.mutate()}
                  className="shrink-0 rounded-lg bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  Add
                </button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-4 space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-muted)] flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-[var(--ss-accent)]" />
              Version History ({survey.versions.length})
            </h2>
            <div className="space-y-1.5">
              {survey.versions.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVersionId(v.id)}
                  className={`w-full rounded-xl border px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                    v.id === activeVersion.id
                      ? 'border-[var(--ss-accent)] bg-[var(--ss-accent-soft)] font-semibold'
                      : 'border-[var(--ss-border)] bg-[var(--ss-bg-page)]'
                  }`}
                >
                  <span className="font-mono">Version {v.version_number}</span>
                  <StatusPill
                    status={v.is_published ? 'published' : 'draft'}
                    label={v.is_published ? 'Published' : 'Draft'}
                  />
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* CENTER PANEL: Metadata Form + Drag-and-Drop Question Canvas */}
        <section
          className={`xl:col-span-5 space-y-4 ${
            mobilePane === 'editor' ? 'block' : 'hidden xl:block'
          }`}
        >
          {/* Survey Metadata Card */}
          <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-muted)]">
                Survey Metadata
              </h2>
              {isEditable && (
                <button
                  type="button"
                  onClick={() => saveMeta.mutate()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] px-3 py-1.5 text-xs font-semibold"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Now
                </button>
              )}
            </div>
            <input
              value={title}
              disabled={!isEditable}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Survey title"
              className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 text-sm font-semibold disabled:opacity-60"
            />
            <textarea
              rows={2}
              value={instructions}
              disabled={!isEditable}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Field worker survey instructions..."
              className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 text-xs disabled:opacity-60"
            />
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-[var(--ss-text-muted)] shrink-0">
                Response Target
              </label>
              <input
                type="number"
                value={responseTarget}
                disabled={!isEditable}
                onChange={(e) => setResponseTarget(e.target.value)}
                placeholder="e.g. 500"
                className="w-32 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs font-mono disabled:opacity-60"
              />
            </div>
          </div>

          {/* Sortable Question List */}
          {activeVersion.questions.length === 0 ? (
            <EmptyState
              icon={<Plus className="h-5 w-5" />}
              title="No questions in this draft yet"
              description="Add your first question below, pick a type from the left palette, or generate drafts with AI Smart Questions."
            />
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext
                items={activeVersion.questions.map((q) => q.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-2.5">
                  {activeVersion.questions.map((q, idx) => (
                    <SortableQuestionCard
                      key={q.id}
                      question={q}
                      index={idx}
                      editable={isEditable}
                      selected={selectedQuestion?.id === q.id}
                      onSelect={(item) => {
                        setSelectedQuestionId(item.id);
                        setRightTab('inspector');
                      }}
                      onDuplicate={(id) => duplicateQuestion.mutate(id)}
                      onRequestDelete={(item) => setDeleteTarget(item)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}

          {/* Add Question Composer */}
          {isEditable && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addQuestion.mutate();
              }}
              className="rounded-2xl bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] border border-[var(--ss-border-nav)] p-5 space-y-3"
            >
              <h3 className="font-bold text-sm text-[var(--ss-accent)] flex items-center gap-1.5">
                <Plus className="h-4 w-4" />
                Add Question to Canvas
              </h3>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <input
                    id="new-question-text"
                    required
                    value={qText}
                    onChange={(e) => setQText(e.target.value)}
                    placeholder="Enter question prompt..."
                    className="w-full rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] px-3 py-2 text-sm"
                  />
                </div>
                <select
                  value={qType}
                  onChange={(e) => setQType(e.target.value as QuestionType)}
                  className="rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] px-3 py-2 text-xs"
                >
                  {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  value={qSectionId}
                  onChange={(e) => setQSectionId(e.target.value)}
                  className="rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] px-3 py-2 text-xs"
                >
                  <option value="">No section</option>
                  {activeVersion.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <input
                  value={qHelp}
                  onChange={(e) => setQHelp(e.target.value)}
                  placeholder="Optional interviewer guidance / help text"
                  className="sm:col-span-2 rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] px-3 py-2 text-xs"
                />
                {OPTION_TYPES.includes(qType) && (
                  <textarea
                    rows={3}
                    value={qOptionsRaw}
                    onChange={(e) => setQOptionsRaw(e.target.value)}
                    placeholder="Answer options (one per line)"
                    className="sm:col-span-2 rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] px-3 py-2 text-xs"
                  />
                )}
                {activeVersion.questions.length > 0 && (
                  <>
                    <select
                      value={qCondSourceId}
                      onChange={(e) => setQCondSourceId(e.target.value)}
                      className="rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] px-3 py-2 text-xs"
                    >
                      <option value="">Always show (no rule)</option>
                      {activeVersion.questions.map((prevQ, i) => (
                        <option key={prevQ.id} value={prevQ.id}>
                          Show only if Q{i + 1} equals...
                        </option>
                      ))}
                    </select>
                    <input
                      value={qCondValue}
                      onChange={(e) => setQCondValue(e.target.value)}
                      placeholder="Expected answer value"
                      disabled={!qCondSourceId}
                      className="rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] px-3 py-2 text-xs disabled:opacity-50"
                    />
                  </>
                )}
              </div>
              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={qRequired}
                    onChange={(e) => setQRequired(e.target.checked)}
                    className="h-4 w-4 accent-[var(--ss-accent)]"
                  />
                  Required Question
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 text-xs font-bold"
                >
                  <Plus className="h-4 w-4" />
                  Add Question
                </button>
              </div>
            </form>
          )}
        </section>

        {/* RIGHT PANEL: Tabbed Question Inspector, Live Preview, & AI Smart Questions */}
        <aside
          className={`xl:col-span-4 space-y-3 ${
            mobilePane === 'inspector' ? 'block' : 'hidden xl:block'
          }`}
        >
          <div className="grid grid-cols-3 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-1 gap-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRightTab('inspector')}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 px-2 transition-colors ${
                rightTab === 'inspector'
                  ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                  : 'text-[var(--ss-text-muted)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Settings
            </button>
            <button
              type="button"
              onClick={() => setRightTab('preview')}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 px-2 transition-colors ${
                rightTab === 'preview'
                  ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                  : 'text-[var(--ss-text-muted)]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview
            </button>
            <button
              type="button"
              onClick={() => setRightTab('ai')}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 px-2 transition-colors ${
                rightTab === 'ai'
                  ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                  : 'text-[var(--ss-text-muted)]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Studio
            </button>
          </div>

          {rightTab === 'inspector' && (
            <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-4 space-y-3 text-xs">
              {!selectedQuestion ? (
                <EmptyState
                  icon={<SlidersHorizontal className="h-5 w-5" />}
                  title="Select a question"
                  description="Click any question card on the center canvas to inspect and update its settings, options, and branching rules."
                />
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    updateQuestion.mutate();
                  }}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-muted)]">
                      Question Inspector
                    </h3>
                    <StatusPill status="live" label={QUESTION_TYPE_LABELS[editType]} />
                  </div>

                  <div>
                    <label className="block font-semibold mb-1 text-[var(--ss-text-muted)]">
                      Question Text
                    </label>
                    <textarea
                      rows={2}
                      required
                      disabled={!isEditable}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 text-xs disabled:opacity-60"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1 text-[var(--ss-text-muted)]">
                        Type
                      </label>
                      <select
                        disabled={!isEditable}
                        value={editType}
                        onChange={(e) => setEditType(e.target.value as QuestionType)}
                        className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2.5 py-2 text-xs disabled:opacity-60"
                      >
                        {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1 text-[var(--ss-text-muted)]">
                        Section
                      </label>
                      <select
                        disabled={!isEditable}
                        value={editSectionId}
                        onChange={(e) => setEditSectionId(e.target.value)}
                        className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2.5 py-2 text-xs disabled:opacity-60"
                      >
                        <option value="">Unsectioned</option>
                        {activeVersion.sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold mb-1 text-[var(--ss-text-muted)]">
                      Help Text
                    </label>
                    <input
                      disabled={!isEditable}
                      value={editHelp}
                      onChange={(e) => setEditHelp(e.target.value)}
                      placeholder="Field guidance..."
                      className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 text-xs disabled:opacity-60"
                    />
                  </div>

                  {OPTION_TYPES.includes(editType) && (
                    <div>
                      <label className="block font-semibold mb-1 text-[var(--ss-text-muted)]">
                        Answer Options (one per line)
                      </label>
                      <textarea
                        rows={4}
                        disabled={!isEditable}
                        value={editOptionsRaw}
                        onChange={(e) => setEditOptionsRaw(e.target.value)}
                        className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 text-xs disabled:opacity-60"
                      />
                    </div>
                  )}

                  <div className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-3 space-y-2">
                    <span className="block font-bold text-[11px] uppercase tracking-wider text-[var(--ss-text-muted)]">
                      Conditional Branching Rule
                    </span>
                    <select
                      disabled={!isEditable}
                      value={editCondSourceId}
                      onChange={(e) => setEditCondSourceId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-2.5 py-1.5 text-xs disabled:opacity-60"
                    >
                      <option value="">No condition (always visible)</option>
                      {activeVersion.questions
                        .filter((q) => q.id !== selectedQuestion.id)
                        .map((q) => (
                          <option key={q.id} value={q.id}>
                            Trigger from: {q.text.slice(0, 40)}
                          </option>
                        ))}
                    </select>
                    {editCondSourceId && (
                      <div className="grid grid-cols-3 gap-1.5">
                        <select
                          disabled={!isEditable}
                          value={editCondAction}
                          onChange={(e) =>
                            setEditCondAction(e.target.value as QuestionCondition['action'])
                          }
                          className="rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-2 py-1 text-[11px]"
                        >
                          <option value="show">Show</option>
                          <option value="hide">Hide</option>
                          <option value="skip_to">Skip To</option>
                        </select>
                        <select
                          disabled={!isEditable}
                          value={editCondOp}
                          onChange={(e) =>
                            setEditCondOp(e.target.value as QuestionCondition['operator'])
                          }
                          className="rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-2 py-1 text-[11px]"
                        >
                          <option value="equals">equals</option>
                          <option value="not_equals">not equals</option>
                          <option value="contains">contains</option>
                          <option value="gt">&gt;</option>
                          <option value="lt">&lt;</option>
                        </select>
                        <input
                          disabled={!isEditable}
                          value={editCondValue}
                          onChange={(e) => setEditCondValue(e.target.value)}
                          placeholder="Value..."
                          className="rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-2 py-1 text-[11px]"
                        />
                      </div>
                    )}
                  </div>

                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!isEditable}
                      checked={editRequired}
                      onChange={(e) => setEditRequired(e.target.checked)}
                      className="h-4 w-4 accent-[var(--ss-accent)]"
                    />
                    <span>Required Question</span>
                  </label>

                  {isEditable && (
                    <button
                      type="submit"
                      className="w-full rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] py-2 font-bold text-xs"
                    >
                      Save Question Settings
                    </button>
                  )}
                </form>
              )}
            </div>
          )}

          {rightTab === 'preview' && (
            <SurveyPreviewPanel
              title={title}
              instructions={instructions}
              sections={activeVersion.sections}
              questions={activeVersion.questions}
            />
          )}

          {rightTab === 'ai' &&
            (isEditable ? (
              <SmartQuestionsPanel
                versionId={activeVersion.id}
                existingQuestions={activeVersion.questions}
                onClose={() => setRightTab('inspector')}
                onApprovedAdd={() => {
                  setFeedback('AI suggestion approved and added to draft.');
                  invalidate();
                }}
              />
            ) : (
              <EmptyState
                icon={<Lock className="h-5 w-5" />}
                title="AI Studio locked on published versions"
                description="Create a new draft version to generate or refine questions using AI Smart Questions."
              />
            ))}
        </aside>
      </div>

      {showImport && isEditable && (
        <BulkImportModal
          versionId={activeVersion.id}
          onClose={() => setShowImport(false)}
          onImported={() => {
            setFeedback('Questions imported to draft.');
            invalidate();
          }}
        />
      )}

      <ConfirmDialog
        open={confirmPublishOpen}
        title="Publish & Lock Survey Version?"
        description="Publishing locks this version against structural edits so collected field responses stay consistent. Future edits will cleanly create a new draft version."
        confirmLabel="Publish Version"
        onCancel={() => setConfirmPublishOpen(false)}
        onConfirm={() => publishSurvey.mutate()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Draft Question?"
        description={`Delete "${deleteTarget?.text ?? ''}" from this draft survey? This action only affects this unpublished draft.`}
        confirmLabel="Delete Question"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteQuestion.mutate(deleteTarget.id);
        }}
      />
    </MotionPage>
  );
}
