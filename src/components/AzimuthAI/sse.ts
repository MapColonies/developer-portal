import type { EventSourceMessage } from 'eventsource-parser';
import type { ChatEvent, Outcome, Source, SourceKind } from './types';

const OUTCOMES: readonly string[] = ['answered', 'not_covered', 'refused', 'handoff'];
const KINDS: readonly string[] = ['page', 'openapi', 'worked_example'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSource(value: unknown): Source | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, title, section, url, kind } = value;
  if (typeof id !== 'number' || !Number.isInteger(id) || typeof title !== 'string' || typeof url !== 'string') {
    return null;
  }
  return {
    id,
    title,
    url,
    section: typeof section === 'string' && section !== '' ? section : undefined,
    kind: typeof kind === 'string' && KINDS.includes(kind) ? (kind as SourceKind) : 'page',
  };
}

function parseSources(value: unknown): Source[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const sources: Source[] = [];
  for (const item of value) {
    const source = parseSource(item);
    if (source === null) {
      return null;
    }
    sources.push(source);
  }
  return sources;
}

/**
 * Interprets a dispatched SSE message as a contract event. Returns null for unknown event names, malformed JSON
 * or a payload that does not match the contract, so a bad event is skipped rather than crashing the widget.
 */
export function parseChatEvent(message: EventSourceMessage): ChatEvent | null {
  let payload: unknown;
  try {
    payload = JSON.parse(message.data);
  } catch {
    return null;
  }
  if (!isRecord(payload)) {
    return null;
  }
  switch (message.event) {
    case 'sources': {
      const sources = parseSources(payload.sources);
      if (typeof payload.conversationId !== 'string' || typeof payload.messageId !== 'string' || sources === null) {
        return null;
      }
      return { type: 'sources', conversationId: payload.conversationId, messageId: payload.messageId, sources };
    }
    case 'text':
      return typeof payload.delta === 'string' ? { type: 'text', delta: payload.delta } : null;
    case 'done': {
      const citations = parseSources(payload.citations);
      if (
        typeof payload.conversationId !== 'string' ||
        typeof payload.messageId !== 'string' ||
        citations === null ||
        typeof payload.outcome !== 'string' ||
        !OUTCOMES.includes(payload.outcome)
      ) {
        return null;
      }
      return {
        type: 'done',
        conversationId: payload.conversationId,
        messageId: payload.messageId,
        citations,
        outcome: payload.outcome as Outcome,
      };
    }
    case 'error':
      return typeof payload.code === 'string' && typeof payload.message === 'string'
        ? { type: 'error', code: payload.code, message: payload.message }
        : null;
    default:
      return null;
  }
}
