import { useEffect, useState } from 'react';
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
  Copy,
  FileUp,
  Globe,
  GripVertical,
  Lock,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { BulkImportModal } from '@/features/surveys/BulkImportModal';
import { SurveyPreviewPanel } from '@/features/surveys/SurveyPreviewPanel';
import {
  QUESTION_TYPE_LABELS,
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
  onDuplicate,
  onDelete,
}: {
  question: SurveyQuestion;
  index: number;
  editable: boolean;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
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
      className="rounded-xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 bg-[#F2F0E9] dark:bg-[#0B3048] p-4 flex items-start gap-3"
    >
      {editable && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="Drag to reorder"
          className="mt-1 cursor-grab opacity-60 hover:opacity-100"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold bg-[#0B3048] text-[#B9F12F] px-2 py-0.5 rounded">
            Q{index + 1}
          </span>
          <span className="text-xs font-semibold opacity-70">
            {QUESTION_TYPE_LABELS[question.question_type]}
          </span>
          {question.is_required && (
            <span className="text-[11px] font-bold bg-[#B9F12F] text-[#0B3048] px-2 py-0.5 rounded-full">
              Required
            </span>
          )}
          {question.conditions.length > 0 && (
            <span className="text-[11px] font-semibold border border-[#0B3048]/30 px-2 py-0.5 rounded-full">
              Conditional
            </span>
          )}
        </div>
        <p className="mt-1.5 font-semibold text-sm">{question.text}</p>
        {question.help_text && <p className="mt-0.5 text-xs opacity-70">{question.help_text}</p>}
        {question.options.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {question.options.map((opt) => (
              <span
                key={opt.value}
                className="text-xs rounded-md border border-[#0B3048]/20 px-2 py-0.5"
              >
                {opt.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {editable && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="Duplicate Question"
            onClick={() => onDuplicate(question.id)}
            className="p-1.5 rounded-lg border border-[#0B3048]/20 hover:bg-[#B9F12F] hover:text-[#0B3048]"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Delete Question"
            onClick={() => onDelete(question.id)}
            className="p-1.5 rounded-lg border border-[#0B3048]/20 hover:bg-[#0B3048] hover:text-[#F2F0E9]"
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
  const [showImport, setShowImport] = useState(false);
  const [showSmartAI, setShowSmartAI] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Survey metadata state (autosave supported)
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [responseTarget, setResponseTarget] = useState('');

  // New Question composer
  const [qText, setQText] = useState('');
  const [qType, setQType] = useState<QuestionType>('short_text');
  const [qHelp, setQHelp] = useState('');
  const [qRequired, setQRequired] = useState(false);
  const [qOptionsRaw, setQOptionsRaw] = useState('');
  const [qCondSourceId, setQCondSourceId] = useState('');
  const [qCondValue, setQCondValue] = useState('');
  const [qSectionId, setQSectionId] = useState('');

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
    onSuccess: () => {
      setFeedback('Draft metadata saved.');
      invalidate();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Save failed'),
  });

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

      return apiFetch(`/surveys/versions/${activeVersion?.id}/questions`, {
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
    onSuccess: () => {
      setQText('');
      setQHelp('');
      setQOptionsRaw('');
      setQCondSourceId('');
      setQCondValue('');
      setFeedback('Question added.');
      setErrorMsg(null);
      invalidate();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to add question'),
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
    onSuccess: () => invalidate(),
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
    return <div className="text-sm opacity-70">Loading Survey Studio...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to={backPath}
            className="p-2 rounded-lg border border-[#0B3048]/20 hover:bg-[#0B3048] hover:text-[#F2F0E9]"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold">{survey.title}</h1>
            <p className="text-xs opacity-75">
              Version {activeVersion.version_number} ·{' '}
              {activeVersion.is_published ? 'Published (Immutable)' : 'Draft (Editable)'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeVersion.id}
            onChange={(e) => setSelectedVersionId(e.target.value)}
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-xs font-semibold text-[#0B3048]"
          >
            {survey.versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.version_number} ({v.is_published ? 'Published' : 'Draft'})
              </option>
            ))}
          </select>

          {activeVersion.is_published && (
            <button
              type="button"
              onClick={() => createDraftVersion.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3.5 py-2 text-xs font-bold"
            >
              <Plus className="h-3.5 w-3.5" />
              Create New Draft Version
            </button>
          )}

          {isEditable && (
            <>
              <button
                type="button"
                onClick={() => setShowImport(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3048]/25 px-3 py-2 text-xs font-bold"
              >
                <FileUp className="h-3.5 w-3.5" />
                Bulk Import
              </button>
              <button
                type="button"
                onClick={() => setShowSmartAI((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-2 text-xs font-bold"
              >
                <Sparkles className="h-3.5 w-3.5" />
                AI Smart Questions
              </button>
            </>
          )}

          {isAdmin && isEditable && (
            <button
              type="button"
              onClick={() => publishSurvey.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold"
            >
              <Globe className="h-3.5 w-3.5" />
              Publish Version
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-2.5 text-sm font-semibold">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-2.5 text-sm">{errorMsg}</div>
      )}

      {!isEditable && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-sm flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#B9F12F]" />
          <span>
            This published version is locked to preserve response integrity. Create a new draft
            version to modify questions.
          </span>
        </div>
      )}

      {showSmartAI && isEditable && (
        <div className="rounded-2xl border-2 border-[#0B3048] bg-[#F2F0E9] p-5 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-bold flex items-center gap-2">
              <Sparkles className="h-4 w-4" /> AI Smart Questions Assistant
            </span>
            <button type="button" onClick={() => setShowSmartAI(false)} className="text-xs underline">
              Close
            </button>
          </div>
          <p className="mt-1 text-xs opacity-75">
            Smart Questions activates in Phase 4 with configurable AI generation, improvement, and
            EN/HI/PA translation.
          </p>
        </div>
      )}

      <div className="grid xl:grid-cols-12 gap-6">
        {/* Left Studio Editor */}
        <div className="xl:col-span-7 space-y-5">
          {/* Metadata */}
          <div className="rounded-2xl border border-[#0B3048]/15 p-5 space-y-3">
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase mb-1">Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-sm text-[#0B3048]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">Target</label>
                <input
                  type="number"
                  value={responseTarget}
                  onChange={(e) => setResponseTarget(e.target.value)}
                  className="w-full rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-sm text-[#0B3048]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">
                Field Worker Instructions
              </label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-sm text-[#0B3048]"
              />
            </div>
            <button
              type="button"
              onClick={() => saveMeta.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3048] text-[#F2F0E9] px-3.5 py-2 text-xs font-bold"
            >
              <Save className="h-3.5 w-3.5 text-[#B9F12F]" />
              Save Metadata
            </button>
          </div>

          {/* Sections */}
          {isEditable && (
            <div className="flex gap-2">
              <input
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
                placeholder="New section title (e.g. Household Sanitation)"
                className="flex-1 rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-sm text-[#0B3048]"
              />
              <button
                type="button"
                disabled={!newSectionTitle.trim()}
                onClick={() => addSection.mutate()}
                className="rounded-lg border border-[#0B3048]/25 px-3.5 py-2 text-xs font-bold disabled:opacity-50"
              >
                + Section
              </button>
            </div>
          )}

          {/* Question List (Drag & Drop) */}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext
              items={activeVersion.questions.map((q) => q.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-3">
                {activeVersion.questions.map((q, idx) => (
                  <SortableQuestionCard
                    key={q.id}
                    question={q}
                    index={idx}
                    editable={isEditable}
                    onDuplicate={(id) => duplicateQuestion.mutate(id)}
                    onDelete={(id) => deleteQuestion.mutate(id)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {/* Add Question Composer */}
          {isEditable && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addQuestion.mutate();
              }}
              className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-5 space-y-3"
            >
              <h3 className="font-bold text-sm text-[#B9F12F]">Add Question</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <input
                    required
                    value={qText}
                    onChange={(e) => setQText(e.target.value)}
                    placeholder="Enter question text..."
                    className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
                  />
                </div>
                <select
                  value={qType}
                  onChange={(e) => setQType(e.target.value as QuestionType)}
                  className="rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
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
                  className="rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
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
                  placeholder="Optional help text"
                  className="sm:col-span-2 rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
                />
                {OPTION_TYPES.includes(qType) && (
                  <textarea
                    rows={3}
                    value={qOptionsRaw}
                    onChange={(e) => setQOptionsRaw(e.target.value)}
                    placeholder="Answer options (one per line)"
                    className="sm:col-span-2 rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
                  />
                )}
                {activeVersion.questions.length > 0 && (
                  <>
                    <select
                      value={qCondSourceId}
                      onChange={(e) => setQCondSourceId(e.target.value)}
                      className="rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-xs"
                    >
                      <option value="">Always show (no condition)</option>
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
                      className="rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-xs disabled:opacity-50"
                    />
                  </>
                )}
              </div>
              <div className="flex items-center justify-between pt-2">
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={qRequired}
                    onChange={(e) => setQRequired(e.target.checked)}
                    className="h-4 w-4 accent-[#B9F12F]"
                  />
                  Required Question
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold"
                >
                  <Plus className="h-4 w-4" />
                  Add Question
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right Live Preview */}
        <div className="xl:col-span-5">
          <SurveyPreviewPanel
            title={title}
            instructions={instructions}
            sections={activeVersion.sections}
            questions={activeVersion.questions}
          />
        </div>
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
    </div>
  );
}
