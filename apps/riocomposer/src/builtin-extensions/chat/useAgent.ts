import type {
  AgentChatClient,
  AgentState,
  ChatMessage,
} from "@riocomposer/sdk";
import { useEffect, useState } from "react";

/** Live agent state and transcript. */
export const useAgent = (agent: AgentChatClient) => {
  const [state, setState] = useState<AgentState | undefined>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    let cancelled = false;
    const subscription = agent.onEvent((event) => {
      if (event.type === "state") setState(event.state);
      if (event.type === "messages") setMessages(event.messages);
      if (event.type === "message") {
        setMessages((current) => {
          const index = current.findIndex((m) => m.id === event.message.id);
          if (index === -1) return [...current, event.message];
          const next = [...current];
          next[index] = event.message;
          return next;
        });
      }
    });
    void Promise.all([agent.getState(), agent.getMessages()]).then(([s, m]) => {
      if (cancelled) return;
      setState(s);
      setMessages(m);
    });
    return () => {
      cancelled = true;
      subscription.dispose();
    };
  }, [agent]);

  return { state, messages };
};
