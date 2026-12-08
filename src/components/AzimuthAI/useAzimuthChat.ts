import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ask, conversationReducer, NEW_CONVERSATION, type ChatMessage } from './conversation';

export interface AzimuthChat {
  messages: ChatMessage[];
  /** a question is in flight (waiting or streaming) */
  busy: boolean;
  send: (text: string) => void;
  stop: () => void;
  /** aborts anything in flight and forgets the conversation */
  reset: () => void;
}

export function useAzimuthChat(endpoint: string): AzimuthChat {
  const [conversation, dispatch] = useReducer(conversationReducer, NEW_CONVERSATION);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const counter = useRef(0);

  useEffect(() => () => controller.current?.abort(), []);

  const { conversationId } = conversation;
  const send = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (text === '' || controller.current !== null) {
        return;
      }
      counter.current += 1;
      const assistantId = `a${counter.current}`;
      const abort = new AbortController();
      controller.current = abort;
      setBusy(true);
      dispatch({ type: 'asked', userId: `u${counter.current}`, assistantId, text });

      void ask({ endpoint, message: text, conversationId, signal: abort.signal, assistantId }, dispatch).finally(() => {
        // a reset() may already have replaced the controller; only clear our own
        if (controller.current === abort) {
          controller.current = null;
          setBusy(false);
        }
      });
    },
    [endpoint, conversationId]
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    dispatch({ type: 'reset' });
  }, []);

  return { messages: conversation.messages, busy, send, stop, reset };
}
