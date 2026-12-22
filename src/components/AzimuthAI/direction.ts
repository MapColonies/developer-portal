import type { ChatMessage } from './conversation';
import { isSuggestedRequestLabel } from './suggested';

export type TextDirection = 'ltr' | 'rtl';

/** a letter of a right-to-left script (Hebrew, Arabic, Syriac, Thaana, N'Ko, ...) */
const RTL_LETTER =
  /^[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}]$/u;
const LETTER = /^\p{L}$/u;

const RLM = '‏';
const LRM = '‎';

/** a run of letters, marks, digits and underscores; runs without a letter are not counted as words */
const WORD = /[\p{L}\p{N}_][\p{L}\p{M}\p{N}_]*/gu;

interface Tally {
  /** direction of the first strong character */
  first?: TextDirection;
  /** the first strong character is an explicit LRM/RLM mark */
  explicit: boolean;
  words: number;
  rtlWords: number;
}

function tally(text: string): Tally {
  let first: TextDirection | undefined;
  let explicit = false;
  for (const char of text) {
    if (char === RLM || char === LRM) {
      first = char === RLM ? 'rtl' : 'ltr';
      explicit = true;
      break;
    }
    if (LETTER.test(char)) {
      first = RTL_LETTER.test(char) ? 'rtl' : 'ltr';
      break;
    }
  }
  let words = 0;
  let rtlWords = 0;
  for (const word of text.match(WORD) ?? []) {
    const letters = Array.from(word).filter((char) => LETTER.test(char));
    if (letters.length === 0) {
      continue;
    }
    words += 1;
    if (letters.some((char) => RTL_LETTER.test(char))) {
      rtlWords += 1;
    }
  }
  return { first, explicit, words, rtlWords };
}

/** below this many words, a text that opens with a left-to-right word is too short to outvote the fallback */
const MIN_WORDS = 4;

function decide({ first, explicit, words, rtlWords }: Tally, fallback?: TextDirection, partial = false): TextDirection {
  if (first === 'rtl' || explicit) {
    return first ?? 'ltr';
  }
  if (fallback !== undefined) {
    if (rtlWords * 2 === words || (partial && words < MIN_WORDS)) {
      return fallback;
    }
    // English words often lead a Hebrew answer ("Elevation API v2 מחזיר"); the majority only settles later
    if (partial && fallback === 'rtl' && rtlWords > 0) {
      return 'rtl';
    }
  }
  return rtlWords * 2 > words ? 'rtl' : 'ltr';
}

/**
 * Direction of plain text. The first strong character decides, as in the Unicode bidi algorithm and `dir="auto"`:
 * the first letter of a right-to-left script gives 'rtl', any other letter 'ltr' (an explicit LRM/RLM mark counts as
 * strong too). One exception: text that opens with a left-to-right word but is mostly right-to-left, such as a
 * Hebrew sentence that starts with an English identifier ("WMTS לא מחזיר תמונות"), is 'rtl' when strictly more than
 * half of its words are right-to-left. Digits, punctuation and symbols are neutral; text without any strong
 * character is 'ltr'.
 */
export function detectDirection(text: string): TextDirection {
  return decide(tally(text));
}

/**
 * Removes what is not prose from Markdown, so that it cannot decide the direction: fenced code (an unclosed fence,
 * as in a half-streamed answer, runs to the end), inline code, link destinations, bare URLs, `[n]` citation markers
 * and the English label line of a Suggested request. A Hebrew answer that opens with a code block or a link still
 * reads as Hebrew.
 */
export function proseOf(markdown: string): string {
  const lines: string[] = [];
  let fence: string | null = null;
  let afterBlank = true;
  let inList = false;
  let inIndentedCode = false;
  for (const line of markdown.split('\n')) {
    const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence === null) {
      if (match) {
        fence = match[1];
        continue;
      }
      const blank = line.trim() === '';
      if (!blank) {
        // as in CommonMark, an indented line after a blank one is code, unless it continues a list item
        inIndentedCode = INDENTED_CODE.test(line) && (inIndentedCode || (afterBlank && !inList));
      }
      if (LIST_ITEM.test(line)) {
        inList = true;
      } else if (!blank && !INDENTED.test(line)) {
        inList = false;
      }
      afterBlank = blank;
      // the engine writes the label in bold
      if (!inIndentedCode && !isSuggestedRequestLabel(line.replace(/\*\*/g, ''))) {
        lines.push(line);
      }
    } else if (match && match[1][0] === fence[0] && match[1].length >= fence.length) {
      fence = null;
    }
  }
  return lines
    .join('\n')
    .replace(/`+[^`]*`+/g, ' ')
    .replace(/\]\([^)\s]*\)/g, ']')
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/\[\d{1,3}\]/g, ' ');
}

const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const TABLE_ROW = /^ {0,3}\|/;
const INDENTED = /^(?: {2,}|\t)/;
const INDENTED_CODE = /^(?: {4}|\t)/;

/**
 * Drops list items (with their indented continuation lines) and table rows. A Hebrew answer often opens with a list
 * or table of English service names, whose words would outvote the Hebrew sentence that follows.
 */
function outsideListsAndTables(prose: string): string {
  const kept: string[] = [];
  let inList = false;
  for (const line of prose.split('\n')) {
    if (LIST_ITEM.test(line)) {
      inList = true;
    } else if (TABLE_ROW.test(line)) {
      inList = false;
    } else if (line.trim() === '') {
      kept.push(line);
    } else if (!(inList && INDENTED.test(line))) {
      inList = false;
      kept.push(line);
    }
  }
  return kept.join('\n');
}

export interface DirectionOptions {
  /**
   * The direction to keep while the text cannot tell yet: fewer than MIN_WORDS words after an opening left-to-right
   * word, or as many right-to-left words as left-to-right ones. For an answer, its question's direction.
   */
  fallback?: TextDirection;
  /** more text is on its way (a streaming answer), so a short or list-only start keeps the fallback */
  partial?: boolean;
}

/**
 * Direction of one chat message (an answer in Markdown, or a plain question): see detectDirection, on its prose
 * outside lists and tables (or on all of it when nothing else is left), with the fallback rules of DirectionOptions.
 */
export function detectMessageDirection(markdown: string, { fallback, partial = false }: DirectionOptions = {}): TextDirection {
  const prose = proseOf(markdown);
  const outside = tally(outsideListsAndTables(prose));
  if (outside.words > 0 || (partial && fallback !== undefined)) {
    return decide(outside, fallback, partial);
  }
  return decide(tally(prose), fallback, partial);
}

export interface ChatDirections {
  /** by message id */
  messages: Map<string, TextDirection>;
  /** the question box */
  draft: TextDirection;
}

/**
 * Directions for the whole panel. An answer, and its Sources, fall back on its question's direction, so a Hebrew
 * answer is right-to-left from its first word; a question and the question box fall back on the previous question's.
 */
export function chatDirections(messages: readonly ChatMessage[], draft: string): ChatDirections {
  const byId = new Map<string, TextDirection>();
  let question: TextDirection | undefined;
  for (const message of messages) {
    if (message.role === 'user') {
      question = detectMessageDirection(message.text, { fallback: question });
      byId.set(message.id, question);
    } else {
      const partial = message.status === 'waiting' || message.status === 'streaming';
      byId.set(message.id, detectMessageDirection(message.text, { fallback: question, partial }));
    }
  }
  return { messages: byId, draft: detectMessageDirection(draft, { fallback: question }) };
}
