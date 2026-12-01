import { useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import type { SurveyQuestion, SurveySection } from '@/types/survey';
import { isQuestionVisible } from '@/utils/surveyConditions';

interface SurveyPreviewPanelProps {
  title: string;
  instructions: string | null;
  sections: SurveySection[];
  questions: SurveyQuestion[];
}

export function SurveyPreviewPanel({
  title,
  instructions,
  sections,
  questions,
}: SurveyPreviewPanelProps) {
  const [mode, setMode] = useState<'desktop' | 'mobile'>('desktop');
  const [answers, setAnswers] = useState<Record<string, unknown>>({});

  const visibleQuestions = questions.filter((q) => isQuestionVisible(q, answers));
  const answeredCount = visibleQuestions.filter((q) => {
    const val = answers[q.id];
    return val !== undefined && val !== '' && (!Array.isArray(val) || val.length > 0);
  }).length;
  const progressPct =
    visibleQuestions.length > 0 ? Math.round((answeredCount / visibleQuestions.length) * 100) : 0;

  return (
    <div className="rounded-2xl border border-[#0B3048]/20 bg-[#F2F0E9] text-[#0B3048] p-5 space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider">Interactive Preview</span>
        <div className="inline-flex rounded-lg bg-[#0B3048] p-1 text-[#F2F0E9]">
          <button
            type="button"
            onClick={() => setMode('desktop')}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${
              mode === 'desktop' ? 'bg-[#B9F12F] text-[#0B3048]' : ''
            }`}
          >
            <Monitor className="h-3.5 w-3.5" />
            Desktop
          </button>
          <button
            type="button"
            onClick={() => setMode('mobile')}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${
              mode === 'mobile' ? 'bg-[#B9F12F] text-[#0B3048]' : ''
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            Mobile
          </button>
        </div>
      </div>

      <div
        className={`mx-auto rounded-2xl border border-[#0B3048]/20 bg-white p-5 transition-all ${
          mode === 'mobile' ? 'max-w-[360px]' : 'w-full'
        }`}
      >
        <h3 className="text-lg font-bold">{title}</h3>
        {instructions && <p className="mt-1 text-xs opacity-75">{instructions}</p>}

        {/* Progress Indicator */}
        <div className="mt-4">
          <div className="flex justify-between text-[11px] font-semibold mb-1">
            <span>Progress</span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#0B3048]/10 overflow-hidden">
            <div
              className="h-full bg-[#B9F12F] transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {visibleQuestions.length === 0 ? (
            <p className="text-sm opacity-65">No visible questions yet.</p>
          ) : (
            visibleQuestions.map((q, idx) => {
              const section = sections.find((s) => s.id === q.section_id);
              return (
                <div key={q.id} className="rounded-xl border border-[#0B3048]/15 p-3.5 space-y-2">
                  {section && (
                    <span className="text-[10px] font-bold uppercase tracking-wider opacity-60">
                      {section.title}
                    </span>
                  )}
                  <label className="block text-sm font-semibold">
                    {idx + 1}. {q.text} {q.is_required && <span className="text-[#0B3048]">*</span>}
                  </label>
                  {q.help_text && <p className="text-xs opacity-70">{q.help_text}</p>}

                  {q.question_type === 'long_text' ? (
                    <textarea
                      rows={3}
                      value={String(answers[q.id] ?? '')}
                      onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                      className="w-full rounded-lg border border-[#0B3048]/20 px-3 py-1.5 text-sm"
                    />
                  ) : q.question_type === 'yes_no' ? (
                    <div className="flex gap-3 text-sm">
                      {['Yes', 'No'].map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          onClick={() => setAnswers({ ...answers, [q.id]: choice })}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                            answers[q.id] === choice
                              ? 'bg-[#B9F12F] border-[#0B3048]'
                              : 'border-[#0B3048]/20'
                          }`}
                        >
                          {choice}
                        </button>
                      ))}
                    </div>
                  ) : q.question_type === 'multiple_choice' || q.question_type === 'likert_scale' ? (
                    <div className="space-y-1.5">
                      {(q.options.length > 0
                        ? q.options
                        : [
                            { label: 'Option 1', value: 'option_1', order_index: 0 },
                            { label: 'Option 2', value: 'option_2', order_index: 1 },
                          ]
                      ).map((opt) => (
                        <label key={opt.value} className="flex items-center gap-2 text-sm">
                          <input
                            type="radio"
                            name={`preview-${q.id}`}
                            checked={answers[q.id] === opt.value}
                            onChange={() => setAnswers({ ...answers, [q.id]: opt.value })}
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  ) : q.question_type === 'checkboxes' ? (
                    <div className="space-y-1.5">
                      {q.options.map((opt) => {
                        const selected = Array.isArray(answers[q.id])
                          ? (answers[q.id] as string[])
                          : [];
                        const checked = selected.includes(opt.value);
                        return (
                          <label key={opt.value} className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setAnswers({
                                  ...answers,
                                  [q.id]: checked
                                    ? selected.filter((v) => v !== opt.value)
                                    : [...selected, opt.value],
                                })
                              }
                            />
                            <span>{opt.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : q.question_type === 'dropdown' ? (
                    <select
                      value={String(answers[q.id] ?? '')}
                      onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                      className="w-full rounded-lg border border-[#0B3048]/20 px-3 py-1.5 text-sm"
                    >
                      <option value="">Select...</option>
                      {q.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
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
                          className={`h-8 w-8 rounded-lg border text-xs font-bold ${
                            answers[q.id] === n ? 'bg-[#B9F12F]' : 'border-[#0B3048]/20'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <input
                      type={
                        q.question_type === 'numerical'
                          ? 'number'
                          : q.question_type === 'date'
                            ? 'date'
                            : q.question_type === 'time'
                              ? 'time'
                              : q.question_type === 'email'
                                ? 'email'
                                : 'text'
                      }
                      placeholder={`Preview (${q.question_type.replace('_', ' ')})`}
                      value={String(answers[q.id] ?? '')}
                      onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                      className="w-full rounded-lg border border-[#0B3048]/20 px-3 py-1.5 text-sm"
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
