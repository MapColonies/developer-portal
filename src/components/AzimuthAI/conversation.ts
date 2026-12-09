import { ChatRequestError, streamChat, type StreamChatOptions } from './api';
import { errorFromStreamEvent, type ChatErrorInfo } from './errors';
import type { ChatEvent, Outcome, Source } from './types';

export type AssistantStatus = 'waiting' | 'streaming' | 'done' | 'stopped' | 'error';

export type ChatMessage =
  | { id: string; role: 'user'; text: string }
  | {
      id: string;
      role: 'assistant';
      text: string;
      status: AssistantStatus;
      /** every passage offered to the LLM; `[n]` markers in the text refer to these */
      sources: Source[];
      /** the sources actually cited, set when the answer is done */
      citations: Source[];
      outcome?: Outcome;
      error?: ChatErrorInfo;
    };

export type AssistantMessage = Extract<ChatMessage, { role: 'assistant' }>;

export interface Conversation {
  messages: ChatMessage[];
  /** the engine's id, sent with the next question; unset until an answer starts and after it expires */
  conversationId?: string;
}

export const NEW_CONVERSATION: Conversation = { messages: [] };

export type ConversationAction =
  | { type: 'asked'; userId: string; assistantId: string; text: string }
  | { type: 'event'; assistantId: string; event: ChatEvent }
  | { type: 'failed'; assistantId: string; error: ChatErrorInfo }
  | { type: 'stopped'; assistantId: string }
  | { type: 'reset' };

/** an assistant message still waiting for, or receiving, its answer (a finished one is never overwritten) */
const isInFlight = (message: AssistantMessage): boolean => message.status === 'waiting' || message.status === 'streaming';

function updateAssistant(state: Conversation, id: string, patch: (message: AssistantMessage) => AssistantMessage): Conversation {
  return { ...state, messages: state.messages.map((m) => (m.id === id && m.role === 'assistant' ? patch(m) : m)) };
}

function applyEvent(state: Conversation, id: string, event: ChatEvent): Conversation {
  switch (event.type) {
    case 'sources':
      return { ...updateAssistant(state, id, (m) => ({ ...m, sources: event.sources })), conversationId: event.conversationId };
    case 'text':
      return event.delta === '' ? state : updateAssistant(state, id, (m) => ({ ...m, text: m.text + event.delta, status: 'streaming' }));
    case 'done':
      return {
        ...updateAssistant(state, id, (m) => ({ ...m, status: 'done', citations: event.citations, outcome: event.outcome })),
        conversationId: event.conversationId,
      };
    case 'error':
      return updateAssistant(state, id, (m) => ({ ...m, status: 'error', error: errorFromStreamEvent(event.code) }));
  }
}

export function conversationReducer(state: Conversation, action: ConversationAction): Conversation {
  switch (action.type) {
    case 'asked':
      return {
        ...state,
        messages: [
          ...state.messages,
          { id: action.userId, role: 'user', text: action.text },
          { id: action.assistantId, role: 'assistant', text: '', status: 'waiting', sources: [], citations: [] },
        ],
      };
    case 'event':
      return applyEvent(state, action.assistantId, action.event);
    case 'failed': {
      const next = updateAssistant(state, action.assistantId, (m) => (isInFlight(m) ? { ...m, status: 'error', error: action.error } : m));
      return action.error.resetConversation ? { ...next, conversationId: undefined } : next;
    }
    case 'stopped':
      return updateAssistant(state, action.assistantId, (m) => (isInFlight(m) ? { ...m, status: 'stopped' } : m));
    case 'reset':
      return NEW_CONVERSATION;
  }
}

export interface AskOptions extends Omit<StreamChatOptions, 'signal'> {
  signal: AbortSignal;
  assistantId: string;
}

/** Streams one answer into the conversation through `dispatch`. Never rejects: failures become a `failed` or `stopped` action. */
export async function ask(options: AskOptions, dispatch: (action: ConversationAction) => void): Promise<void> {
  const { assistantId, ...request } = options;
  const { signal } = request;
  try {
    await streamChat(request, (event) => {
      // Stop or New chat already happened; a chunk read just before it must not touch the conversation
      if (!signal.aborted) {
        dispatch({ type: 'event', assistantId, event });
      }
    });
  } catch (error: unknown) {
    if (signal.aborted) {
      dispatch({ type: 'stopped', assistantId });
      return;
    }
    dispatch({ type: 'failed', assistantId, error: error instanceof ChatRequestError ? error.info : errorFromStreamEvent('internal') });
  }
}
