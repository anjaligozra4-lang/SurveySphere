import type { QuestionCondition, SurveyQuestion } from '@/types/survey';

function matchCondition(cond: QuestionCondition, answer: unknown): boolean {
  if (answer === undefined || answer === null || answer === '') return false;
  const expected = cond.expected_value_json;

  switch (cond.operator) {
    case 'equals':
      return String(answer).toLowerCase() === String(expected).toLowerCase();
    case 'not_equals':
      return String(answer).toLowerCase() !== String(expected).toLowerCase();
    case 'contains':
      if (Array.isArray(answer)) {
        return answer.map(String).includes(String(expected));
      }
      return String(answer).toLowerCase().includes(String(expected).toLowerCase());
    case 'gt':
      return Number(answer) > Number(expected);
    case 'lt':
      return Number(answer) < Number(expected);
    case 'in':
      return Array.isArray(expected) && expected.map(String).includes(String(answer));
    default:
      return true;
  }
}

export function isQuestionVisible(
  question: SurveyQuestion,
  answers: Record<string, unknown>
): boolean {
  if (!question.conditions || question.conditions.length === 0) return true;

  const showRules = question.conditions.filter((c) => c.action === 'show' || c.action === 'skip_to');
  const hideRules = question.conditions.filter((c) => c.action === 'hide');

  for (const h of hideRules) {
    if (matchCondition(h, answers[h.source_question_id])) return false;
  }

  if (showRules.length > 0) {
    return showRules.some((s) => matchCondition(s, answers[s.source_question_id]));
  }
  return true;
}
