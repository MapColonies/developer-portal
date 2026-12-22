import type { Source } from './types';

/** Escapes a URL for use as a Markdown link destination written in angle brackets. */
function toDestination(url: string): string {
  return `<${url.replace(/[<>\s]/g, (c) => encodeURIComponent(c))}>`;
}

const MARKER = /\[(\d{1,3})\]/g;
// an index like `values[1]` follows an identifier; the engine's prompt puts citations after a sentence instead
const WORD_CHAR = /[A-Za-z0-9_]/;

/**
 * The spans of link labels `[...]` that are followed by `(`, so a marker inside one is not linked again. `text` is one
 * paragraph with its code spans blanked out, so a label may contain code or wrap onto the next line.
 */
function linkLabelSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === '[') {
      open.push(i);
    } else if (text[i] === ']') {
      const start = open.pop();
      if (start !== undefined && text[i + 1] === '(') {
        spans.push([start, i]);
      }
    }
  }
  return spans;
}

// a code span closes only with a backtick run as long as the one that opened it
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;

function linkMarkers(paragraph: string, byId: Map<number, Source>): string {
  const code = Array.from(paragraph.matchAll(CODE_SPAN), (m): [number, number] => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
  const masked = code.reduce((text, [start, end]) => text.slice(0, start) + ' '.repeat(end - start) + text.slice(end), paragraph);
  const labels = linkLabelSpans(masked);
  return paragraph.replace(MARKER, (match, digits: string, offset: number) => {
    const source = byId.get(Number(digits));
    if (!source) {
      return match;
    }
    const before = paragraph[offset - 1] ?? '';
    const after = paragraph[offset + match.length];
    // already a link text `[1](...)`, a definition `[1]: ...`, an escaped `\[1]` or an image `![1]`
    // (adjacent markers like `[1][2]` are both converted)
    const atLineStart = before === '' || before === '\n';
    if (before === '\\' || before === '!' || after === '(' || (after === ':' && atLineStart) || WORD_CHAR.test(before)) {
      return match;
    }
    const inside = ([start, end]: [number, number]): boolean => start < offset && offset + match.length <= end;
    if (code.some(([start, end]) => start <= offset && offset < end) || labels.some(inside)) {
      return match;
    }
    return `[\\[${digits}\\]](${toDestination(source.url)})`;
  });
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const QUOTE = /^ {0,3}> ?/;
const HEADING = /^ {0,3}#{1,6}(\s|$)/;
// lines that open a block of their own even without a blank line before them: a heading, a list item or a table row
const BLOCK_START = /^(?: {0,3}#{1,6}(?:\s|$)|\s*(?:[-+*]|\d{1,9}[.)])(?:\s|$)|\s*\|)/;

function linkBlocks(markdown: string, byId: Map<number, Source>): string {
  const out: string[] = [];
  let paragraph: string[] = [];
  let quote: string[] = [];
  const flush = (): void => {
    if (paragraph.length > 0) {
      out.push(linkMarkers(paragraph.join('\n'), byId));
      paragraph = [];
    }
    if (quote.length > 0) {
      // a quote holds Markdown of its own, so link it as a document and put each line's `>` back
      const prefixes = quote.map((line) => QUOTE.exec(line)?.[0] ?? '');
      const inner = linkBlocks(quote.map((line, i) => line.slice(prefixes[i].length)).join('\n'), byId);
      out.push(...inner.split('\n').map((line, i) => prefixes[i] + line));
      quote = [];
    }
  };
  let fence: string | null = null;
  for (const line of markdown.split('\n')) {
    const fenceMatch = FENCE.exec(line);
    if (fence !== null) {
      // a closing fence uses the same character and is at least as long as the opening one
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) {
        fence = null;
      }
      out.push(line);
    } else if (QUOTE.test(line)) {
      if (quote.length === 0) {
        flush();
      }
      quote.push(line);
    } else if (fenceMatch) {
      flush();
      fence = fenceMatch[1];
      out.push(line);
    } else if (line.trim() === '') {
      flush();
      out.push(line);
    } else {
      if (quote.length > 0 || BLOCK_START.test(line)) {
        flush();
      }
      paragraph.push(line);
      if (HEADING.test(line)) {
        flush();
      }
    }
  }
  flush();
  return out.join('\n');
}

/**
 * Turns the answer's `[n]` markers into Markdown links to the cited Source. Markers that match no source,
 * and anything inside fenced or inline code, are left untouched. Pure string-to-string, so it also works on
 * the partial text of a stream (an incomplete `[1` is simply not a marker yet).
 */
export function linkCitationMarkers(markdown: string, sources: readonly Source[]): string {
  if (sources.length === 0) {
    return markdown;
  }
  return linkBlocks(markdown, new Map(sources.map((source) => [source.id, source])));
}
