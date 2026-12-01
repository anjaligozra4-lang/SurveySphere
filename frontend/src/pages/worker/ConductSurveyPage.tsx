import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Loader2, MapPin, Save, Send, Upload, WifiOff } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { WorkerTrackingBanner } from '@/components/WorkerTrackingBanner';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import type { SurveyQuestion, SurveyVersion } from '@/types/survey';
import type { SurveyResponseItem, TaskSummary } from '@/types/task';
import {
  cacheTaskForm,
  deleteLocalDraft,
  enqueueOfflineSubmission,
  getCachedTaskForm,
  getLocalDraft,
  saveLocalDraft,
} from '@/utils/offlineStore';
import { isQuestionVisible } from '@/utils/surveyConditions';

export default function ConductSurveyPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const navigate = useNavigate();
  const { isOnline, refreshQueueCounts } = useOfflineSync();

  const [selectedTaskId, setSelectedTaskId] = useState(taskId ?? '');
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [responseId, setResponseId] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const startedAtRef = useRef<string>(new Date().toISOString());
  const [gps, setGps] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: myTasks = [] } = useQuery({
    queryKey: ['worker-tasks'],
    queryFn: () => apiFetch<TaskSummary[]>('/tasks'),
    enabled: isOnline,
  });

  useEffect(() => {
    if (!selectedTaskId && myTasks.length > 0) {
      const active = myTasks.find((t) =>
        ['accepted', 'in_progress', 'assigned', 'rejected'].includes(t.status)
      );
      if (active) setSelectedTaskId(active.id);
    }
  }, [myTasks, selectedTaskId]);

  const { data: formVersion, isLoading } = useQuery({
    queryKey: ['task-form', selectedTaskId],
    enabled: Boolean(selectedTaskId),
    queryFn: async () => {
      if (navigator.onLine) {
        const version = await apiFetch<SurveyVersion>(`/tasks/${selectedTaskId}/form`);
        await cacheTaskForm(selectedTaskId, version);
        return version;
      }
      const cached = await getCachedTaskForm(selectedTaskId);
      if (!cached) throw new Error('Survey form is not cached for offline use yet.');
      return cached;
    },
  });

  useEffect(() => {
    if (!selectedTaskId) return;
    void (async () => {
      const local = await getLocalDraft(selectedTaskId);
      if (local) {
        setAnswers(local.answers);
        setIdempotencyKey(local.idempotencyKey);
        startedAtRef.current = local.startedAt;
        if (local.gpsLatitude !== null && local.gpsLongitude !== null) {
          setGps({
            lat: local.gpsLatitude,
            lng: local.gpsLongitude,
            acc: local.gpsAccuracyMeters ?? 0,
          });
        }
      }
    })();
  }, [selectedTaskId]);

  const captureGPS = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Browser geolocation is unavailable.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          acc: pos.coords.accuracy,
        });
        setStatusMsg('GPS coordinates captured with your consent.');
      },
      () => setErrorMsg('Unable to read GPS location. Please allow location permission.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const buildAnswerPayload = (questions: SurveyQuestion[]) =>
    questions.map((q) => {
      const val = answers[q.id];
      if (typeof val === 'number') {
        return { question_id: q.id, answer_numeric: val, answer_text: String(val) };
      }
      if (Array.isArray(val) || (typeof val === 'object' && val !== null)) {
        return { question_id: q.id, answer_json: val };
      }
      return {
        question_id: q.id,
        answer_text: val !== undefined && val !== null ? String(val) : null,
      };
    });

  const saveDraft = async (): Promise<SurveyResponseItem | null> => {
    if (!formVersion || !selectedTaskId) return null;
    setErrorMsg(null);
    await saveLocalDraft({
      taskId: selectedTaskId,
      idempotencyKey,
      surveyVersionId: formVersion.id,
      startedAt: startedAtRef.current,
      answers,
      gpsLatitude: gps?.lat ?? null,
      gpsLongitude: gps?.lng ?? null,
      gpsAccuracyMeters: gps?.acc ?? null,
      updatedAt: new Date().toISOString(),
    });

    if (!navigator.onLine) {
      setStatusMsg('Draft saved locally on device (offline mode).');
      return null;
    }

    const saved = await apiFetch<SurveyResponseItem>('/responses/draft', {
      method: 'POST',
      body: JSON.stringify({
        idempotency_key: idempotencyKey,
        task_id: selectedTaskId,
        started_at: startedAtRef.current,
        gps_latitude: gps?.lat ?? null,
        gps_longitude: gps?.lng ?? null,
        gps_accuracy_meters: gps?.acc ?? null,
        answers: buildAnswerPayload(formVersion.questions),
      }),
    });
    setResponseId(saved.id);
    setStatusMsg('Draft saved.');
    return saved;
  };

  const handleFileUpload = async (questionId: string, file: File) => {
    if (!navigator.onLine) {
      setErrorMsg('File uploads require connectivity before submitting.');
      return;
    }
    try {
      const draft = responseId ? { id: responseId } : await saveDraft();
      if (!draft) return;
      const fd = new FormData();
      fd.append('question_id', questionId);
      fd.append('file', file);
      const att = await apiFetch<{ id: string; file_name: string }>(
        `/responses/${draft.id}/attachments`,
        { method: 'POST', body: fd }
      );
      setAnswers((prev) => ({ ...prev, [questionId]: att.file_name }));
      setStatusMsg(`Uploaded ${att.file_name}`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'File upload failed');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formVersion || !selectedTaskId) return;
    setSubmitting(true);
    setErrorMsg(null);
    const submittedAt = new Date().toISOString();
    const durationSeconds = Math.max(
      0,
      Math.round((Date.parse(submittedAt) - Date.parse(startedAtRef.current)) / 1000)
    );

    try {
      if (!navigator.onLine) {
        await enqueueOfflineSubmission({
          idempotencyKey,
          taskId: selectedTaskId,
          surveyVersionId: formVersion.id,
          startedAt: startedAtRef.current,
          submittedAt,
          durationSeconds,
          gpsLatitude: gps?.lat ?? null,
          gpsLongitude: gps?.lng ?? null,
          gpsAccuracyMeters: gps?.acc ?? null,
          answers: buildAnswerPayload(formVersion.questions),
          status: 'pending',
        });
        await refreshQueueCounts();
        setStatusMsg('Offline response queued and will sync automatically when online.');
        return;
      }

      const draft = await saveDraft();
      if (!draft) return;
      await apiFetch(`/responses/${draft.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          started_at: startedAtRef.current,
          submitted_at: submittedAt,
          duration_seconds: durationSeconds,
          gps_latitude: gps?.lat ?? null,
          gps_longitude: gps?.lng ?? null,
          gps_accuracy_meters: gps?.acc ?? null,
          answers: buildAnswerPayload(formVersion.questions),
        }),
      });
      await deleteLocalDraft(selectedTaskId);
      navigate('/worker/submissions');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const visibleQuestions = formVersion
    ? formVersion.questions.filter((q) => isQuestionVisible(q, answers))
    : [];

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <WorkerTrackingBanner taskId={selectedTaskId || undefined} />

      {!isOnline && (
        <div className="rounded-xl bg-[#0B3048] text-[#B9F12F] px-4 py-2.5 text-xs font-bold flex items-center gap-2">
          <WifiOff className="h-4 w-4" />
          Offline Mode: Cached forms can be completed and queued safely for automatic sync.
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Conduct Survey</h1>
          <p className="text-xs opacity-75">Complete all required fields and submit securely.</p>
        </div>
        {myTasks.length > 0 && (
          <select
            value={selectedTaskId}
            onChange={(e) => setSelectedTaskId(e.target.value)}
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-xs font-semibold text-[#0B3048]"
          >
            <option value="">Choose task...</option>
            {myTasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.status})
              </option>
            ))}
          </select>
        )}
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-2.5 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-2.5 text-xs">{errorMsg}</div>
      )}

      {isLoading ? (
        <p className="text-sm opacity-70">Loading questionnaire...</p>
      ) : !formVersion ? (
        <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
          Select an active task to open its survey form.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] p-4 flex items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold">Consent-Based GPS Stamp</p>
              <p className="opacity-75">
                {gps
                  ? `${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (±${Math.round(gps.acc)}m)`
                  : 'Optional location capture when authorized'}
              </p>
            </div>
            <button
              type="button"
              onClick={captureGPS}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-2 font-bold shrink-0"
            >
              <MapPin className="h-3.5 w-3.5" />
              Capture GPS
            </button>
          </div>

          {visibleQuestions.map((q, idx) => (
            <div
              key={q.id}
              className="rounded-2xl border border-[#0B3048]/15 bg-white text-[#0B3048] p-4 space-y-2"
            >
              <label className="block text-sm font-bold">
                {idx + 1}. {q.text} {q.is_required && <span>*</span>}
              </label>
              {q.help_text && <p className="text-xs opacity-70">{q.help_text}</p>}

              {q.question_type === 'long_text' ? (
                <textarea
                  rows={3}
                  required={q.is_required}
                  value={String(answers[q.id] ?? '')}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  className="w-full rounded-lg border border-[#0B3048]/20 px-3 py-2 text-sm"
                />
              ) : q.question_type === 'yes_no' ? (
                <div className="flex gap-3">
                  {['Yes', 'No'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setAnswers({ ...answers, [q.id]: opt })}
                      className={`px-4 py-2 rounded-lg border text-xs font-bold ${
                        answers[q.id] === opt ? 'bg-[#B9F12F] border-[#0B3048]' : 'border-[#0B3048]/20'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              ) : q.question_type === 'multiple_choice' || q.question_type === 'likert_scale' ? (
                <div className="space-y-2">
                  {q.options.map((o) => (
                    <label key={o.value} className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name={q.id}
                        checked={answers[q.id] === o.value}
                        onChange={() => setAnswers({ ...answers, [q.id]: o.value })}
                      />
                      <span>{o.label}</span>
                    </label>
                  ))}
                </div>
              ) : q.question_type === 'checkboxes' ? (
                <div className="space-y-2">
                  {q.options.map((o) => {
                    const current = Array.isArray(answers[q.id]) ? (answers[q.id] as string[]) : [];
                    const checked = current.includes(o.value);
                    return (
                      <label key={o.value} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAnswers({
                              ...answers,
                              [q.id]: checked
                                ? current.filter((x) => x !== o.value)
                                : [...current, o.value],
                            })
                          }
                        />
                        <span>{o.label}</span>
                      </label>
                    );
                  })}
                </div>
              ) : q.question_type === 'dropdown' ? (
                <select
                  required={q.is_required}
                  value={String(answers[q.id] ?? '')}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  className="w-full rounded-lg border border-[#0B3048]/20 px-3 py-2 text-sm"
                >
                  <option value="">Select...</option>
                  {q.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : q.question_type === 'rating_scale' ? (
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setAnswers({ ...answers, [q.id]: n })}
                      className={`h-9 w-9 rounded-lg border font-bold text-sm ${
                        answers[q.id] === n ? 'bg-[#B9F12F]' : 'border-[#0B3048]/20'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              ) : q.question_type === 'file_upload' || q.question_type === 'image_upload' ? (
                <label className="inline-flex items-center gap-2 rounded-lg border border-[#0B3048]/25 px-3 py-2 text-xs font-semibold cursor-pointer">
                  <Upload className="h-4 w-4" />
                  <span>{answers[q.id] ? String(answers[q.id]) : 'Upload file / photo'}</span>
                  <input
                    type="file"
                    accept={q.question_type === 'image_upload' ? 'image/*' : undefined}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(q.id, f);
                    }}
                  />
                </label>
              ) : q.question_type === 'gps_location' ? (
                <button
                  type="button"
                  onClick={() => {
                    navigator.geolocation?.getCurrentPosition((p) => {
                      setAnswers({
                        ...answers,
                        [q.id]: { lat: p.coords.latitude, lng: p.coords.longitude },
                      });
                    });
                  }}
                  className="rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-2 text-xs font-bold"
                >
                  {answers[q.id] ? 'GPS Point Saved' : 'Record GPS Point'}
                </button>
              ) : (
                <input
                  required={q.is_required}
                  type={
                    q.question_type === 'numerical'
                      ? 'number'
                      : q.question_type === 'date'
                        ? 'date'
                        : q.question_type === 'time'
                          ? 'time'
                          : q.question_type === 'email'
                            ? 'email'
                            : q.question_type === 'phone'
                              ? 'tel'
                              : 'text'
                  }
                  value={String(answers[q.id] ?? '')}
                  onChange={(e) =>
                    setAnswers({
                      ...answers,
                      [q.id]:
                        q.question_type === 'numerical' && e.target.value !== ''
                          ? Number(e.target.value)
                          : e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-[#0B3048]/20 px-3 py-2 text-sm"
                />
              )}
            </div>
          ))}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => void saveDraft()}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-[#0B3048]/25 py-3 text-sm font-bold"
            >
              <Save className="h-4 w-4" />
              Save Draft
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#B9F12F] text-[#0B3048] py-3 text-sm font-bold"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {isOnline ? 'Submit Response' : 'Queue Offline Submission'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
