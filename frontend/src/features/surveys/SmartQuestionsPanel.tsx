import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Languages, Loader2, Sparkles, Wand2, X } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import { QUESTION_TYPE_LABELS, type QuestionType, type SurveyQuestion } from '@/types/survey';

interface SuggestedQuestion {
  text: string;
  question_type: QuestionType;
  options: string[];
  is_required: boolean;
  help_text: string | null;
  section: string | null;
  rationale: string | null;
}

interface SmartQuestionsPanelProps {
  versionId: string;
  existingQuestions: SurveyQuestion[];
  onClose: () => void;
  onApprovedAdd: () => void;
}

export function SmartQuestionsPanel({
  versionId,
  existingQuestions,
  onClose,
  onApprovedAdd,
}: SmartQuestionsPanelProps) {
  const [tab, setTab] = useState<'generate' | 'improve' | 'translate' | 'assistant'>('generate');
  const [topic, setTopic] = useState('');
  const [objective, setObjective] = useState('');
  const [audience, setAudience] = useState('Field respondents');
  const [numQuestions, setNumQuestions] = useState(5);
  const [language, setLanguage] = useState<'English' | 'Hindi' | 'Punjabi'>('English');
  const [improveGoal, setImproveGoal] = useState('improve_clarity');
  const [targetLang, setTargetLang] = useState<'English' | 'Hindi' | 'Punjabi'>('Hindi');
  const [assistantPrompt, setAssistantPrompt] = useState('');

  const [suggestions, setSuggestions] = useState<SuggestedQuestion[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [approvedIdx, setApprovedIdx] = useState<number[]>([]);

  const { data: aiStatus } = useQuery({
    queryKey: ['ai-status'],
    queryFn: () =>
      apiFetch<{ enabled: boolean; configured: boolean; provider: string; model: string }>(
        '/ai/status'
      ),
  });

  const generateMut = useMutation({
    mutationFn: () =>
      apiFetch<{ suggestions: SuggestedQuestion[] }>('/ai/questions/generate', {
        method: 'POST',
        body: JSON.stringify({
          topic,
          objective,
          target_audience: audience,
          num_questions: numQuestions,
          language,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setApprovedIdx([]);
      setSuggestions(res.suggestions);
      setNotes([]);
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'AI request failed'),
  });

  const improveMut = useMutation({
    mutationFn: () =>
      apiFetch<{
        findings: Array<{
          suggested_text: string;
          recommended_type: QuestionType;
          suggested_options: string[];
          explanation: string;
        }>;
      }>('/ai/questions/improve', {
        method: 'POST',
        body: JSON.stringify({
          goal: improveGoal,
          questions: existingQuestions.map((q) => ({
            id: q.id,
            text: q.text,
            question_type: q.question_type,
            options: q.options.map((o) => o.label),
          })),
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setApprovedIdx([]);
      setSuggestions(
        res.findings.map((f) => ({
          text: f.suggested_text,
          question_type: f.recommended_type,
          options: f.suggested_options,
          is_required: false,
          help_text: null,
          section: null,
          rationale: f.explanation,
        }))
      );
      setNotes([]);
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'AI improve failed'),
  });

  const translateMut = useMutation({
    mutationFn: () =>
      apiFetch<{
        translations: Array<{
          translated_text: string;
          translated_options: string[];
          question_type: QuestionType;
        }>;
      }>('/ai/questions/translate', {
        method: 'POST',
        body: JSON.stringify({
          source_language: 'English',
          target_language: targetLang,
          questions: existingQuestions.map((q) => ({
            id: q.id,
            text: q.text,
            question_type: q.question_type,
            options: q.options.map((o) => o.label),
          })),
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setApprovedIdx([]);
      setSuggestions(
        res.translations.map((t) => ({
          text: t.translated_text,
          question_type: t.question_type,
          options: t.translated_options,
          is_required: false,
          help_text: null,
          section: null,
          rationale: `Translated to ${targetLang}`,
        }))
      );
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Translation failed'),
  });

  const assistantMut = useMutation({
    mutationFn: () =>
      apiFetch<{
        summary: string;
        suggested_questions: SuggestedQuestion[];
        warnings: string[];
      }>('/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          instruction: assistantPrompt,
          current_questions: existingQuestions.map((q) => ({
            id: q.id,
            text: q.text,
            question_type: q.question_type,
            options: q.options.map((o) => o.label),
          })),
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setApprovedIdx([]);
      setSuggestions(res.suggested_questions);
      setNotes([res.summary, ...res.warnings].filter(Boolean));
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Assistant failed'),
  });

  const approveAndAdd = async (idx: number) => {
    const item = suggestions[idx];
    await apiFetch(`/surveys/versions/${versionId}/questions`, {
      method: 'POST',
      body: JSON.stringify({
        question_type: item.question_type,
        text: item.text,
        help_text: item.help_text,
        is_required: item.is_required,
        options: item.options.map((label, oIdx) => ({
          label,
          value: label.toLowerCase().replace(/\s+/g, '_'),
          order_index: oIdx,
        })),
      }),
    });
    setApprovedIdx((prev) => [...prev, idx]);
    onApprovedAdd();
  };

  const busy =
    generateMut.isPending ||
    improveMut.isPending ||
    translateMut.isPending ||
    assistantMut.isPending;

  return (
    <div className="rounded-2xl border-2 border-[#0B3048] bg-[#F2F0E9] text-[#0B3048] p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold">
          <Sparkles className="h-4 w-4" />
          <span>Smart Questions Studio</span>
          {aiStatus && (
            <span className="rounded-full bg-[#0B3048] text-[#B9F12F] px-2.5 py-0.5 text-[11px]">
              {aiStatus.configured ? `${aiStatus.provider} · Ready` : 'Not Configured'}
            </span>
          )}
        </div>
        <button type="button" onClick={onClose} className="p-1 rounded hover:bg-[#0B3048]/10">
          <X className="h-4 w-4" />
        </button>
      </div>

      {aiStatus && !aiStatus.configured && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-xs">
          AI provider is currently unconfigured (`AI_ENABLED` / `AI_API_KEY` in `backend/.env`). You
          can connect it anytime; manual Survey Studio remains fully operational.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['generate', 'Generate'],
            ['improve', 'Improve & Audit'],
            ['translate', 'Translate (EN/HI/PA)'],
            ['assistant', 'Form Assistant'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
              tab === key ? 'bg-[#0B3048] text-[#B9F12F]' : 'border border-[#0B3048]/20'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'generate' && (
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Survey Topic (e.g. Public Transportation)"
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
          />
          <input
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            placeholder="Target Audience"
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
          />
          <input
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="Survey Objective"
            className="sm:col-span-2 rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={20}
              value={numQuestions}
              onChange={(e) => setNumQuestions(Number(e.target.value))}
              className="w-24 rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
            />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'English' | 'Hindi' | 'Punjabi')}
              className="flex-1 rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Punjabi">Punjabi</option>
            </select>
          </div>
          <button
            type="button"
            disabled={busy || !topic || !objective}
            onClick={() => generateMut.mutate()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            Generate Suggestions
          </button>
        </div>
      )}

      {tab === 'improve' && (
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <select
            value={improveGoal}
            onChange={(e) => setImproveGoal(e.target.value)}
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
          >
            <option value="improve_clarity">Improve Clarity</option>
            <option value="simplify_wording">Simplify Wording</option>
            <option value="detect_ambiguous">Detect Ambiguous Questions</option>
            <option value="detect_bias">Detect Leading / Biased Questions</option>
            <option value="detect_repetitive">Identify Repetitive Questions</option>
            <option value="recommend_missing">Recommend Missing Questions</option>
            <option value="suggest_options">Suggest Suitable Options</option>
            <option value="recommend_type">Recommend Better Types</option>
          </select>
          <button
            type="button"
            disabled={busy || existingQuestions.length === 0}
            onClick={() => improveMut.mutate()}
            className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            Analyze {existingQuestions.length} Questions
          </button>
        </div>
      )}

      {tab === 'translate' && (
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value as 'English' | 'Hindi' | 'Punjabi')}
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
          >
            <option value="Hindi">Translate to Hindi</option>
            <option value="Punjabi">Translate to Punjabi</option>
            <option value="English">Translate to English</option>
          </select>
          <button
            type="button"
            disabled={busy || existingQuestions.length === 0}
            onClick={() => translateMut.mutate()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            <Languages className="h-4 w-4" />
            Translate Draft Questions
          </button>
        </div>
      )}

      {tab === 'assistant' && (
        <div className="flex gap-2 text-sm">
          <input
            value={assistantPrompt}
            onChange={(e) => setAssistantPrompt(e.target.value)}
            placeholder="e.g. Add 5 questions about drinking water quality for rural respondents"
            className="flex-1 rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2"
          />
          <button
            type="button"
            disabled={busy || !assistantPrompt.trim()}
            onClick={() => assistantMut.mutate()}
            className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            Ask Assistant
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-xs">{errorMsg}</div>
      )}

      {notes.map((n, i) => (
        <div key={i} className="rounded-xl border border-[#0B3048]/20 bg-white px-4 py-2.5 text-xs">
          {n}
        </div>
      ))}

      {suggestions.length > 0 && (
        <div className="space-y-3 pt-2">
          <p className="text-xs font-bold uppercase opacity-70">
            Editable Suggestions (Explicit Approval Required)
          </p>
          {suggestions.map((s, idx) => (
            <div key={idx} className="rounded-xl border border-[#0B3048]/20 bg-white p-3.5 space-y-2">
              <div className="flex items-start gap-2">
                <input
                  value={s.text}
                  onChange={(e) =>
                    setSuggestions((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, text: e.target.value } : item))
                    )
                  }
                  className="flex-1 rounded border border-[#0B3048]/20 px-2.5 py-1 text-sm font-medium"
                />
                <span className="text-xs font-semibold px-2 py-1 rounded bg-[#F2F0E9]">
                  {QUESTION_TYPE_LABELS[s.question_type]}
                </span>
              </div>
              {s.rationale && <p className="text-xs opacity-70">{s.rationale}</p>}
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={approvedIdx.includes(idx)}
                  onClick={() => void approveAndAdd(idx)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" />
                  {approvedIdx.includes(idx) ? 'Added to Draft' : 'Approve & Add to Draft'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
