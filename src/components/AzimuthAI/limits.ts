/** The engine's default `maxQuestionChars`. A deploy that changes it there sets AZIMUTH_MAX_QUESTION_CHARS to match. */
export const DEFAULT_MAX_QUESTION_CHARS = 4000;

// the count appears once a question gets this close to the limit, so short questions stay uncluttered
const COUNTER_FROM = 0.8;

export interface QuestionLength {
  over: boolean;
  /** e.g. "3,200 / 4,000", shown near the limit */
  counter?: string;
  /** why Send is disabled */
  message?: string;
}

export function resolveMaxQuestionChars(configured: unknown, warn?: (message: string) => void): number {
  const unset = configured === undefined || (typeof configured === 'string' && configured.trim() === '');
  const value = typeof configured === 'string' && !unset ? Number(configured) : configured;
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (!unset) {
    warn?.(
      `AZIMUTH_MAX_QUESTION_CHARS="${String(configured)}" is not a positive whole number; ` +
        `the widget uses the default ${DEFAULT_MAX_QUESTION_CHARS}.`,
    );
  }
  return DEFAULT_MAX_QUESTION_CHARS;
}

const format = (n: number): string => n.toLocaleString('en-US');

/** The widget sends the trimmed question, and the engine compares its `length` (UTF-16 code units) to the limit. */
export function questionLength(draft: string, max: number): QuestionLength {
  const length = draft.trim().length;
  if (length < max * COUNTER_FROM) {
    return { over: false };
  }
  const counter = `${format(length)} / ${format(max)}`;
  if (length <= max) {
    return { over: false, counter };
  }
  return {
    over: true,
    counter,
    message: `That question is too long: AzimuthAI takes up to ${format(max)} characters. Please shorten it, or split it into smaller questions.`,
  };
}
