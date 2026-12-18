import {
  type AgentBackendStatus,
  type AgentModel,
  type ChatImage,
  type ChatMessage,
  IN_APP_AGENT,
  type WidgetProps,
} from "@riocomposer/sdk";
import {
  ActivityIndicator,
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
  Skeleton,
} from "@riocomposer/ui";
import { ArrowUp, History, Plus, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MAIN_CHAT } from "../../common/agentChats";
import { splitPrompts } from "../../common/agentPrompts";
import { ApprovalCards } from "./ApprovalCards";
import {
  IMAGE_TOKEN,
  IMAGE_TOKEN_AT_END,
  imageFiles,
  imageToken,
  readImage,
} from "./images";
import { Message } from "./Message";
import { ModelSetup } from "./ModelSetup";
import { PromptTags } from "./PromptTags";
import { spacing, visibleMessages } from "./spacing";
import { useAgent } from "./useAgent";

type Pending = {
  message: ChatMessage;
  /** What is being waited for before the host has the message: the prompts to render, then the agent to take it. */
  stage: "preparing" | "sending";
  /** How many user messages the transcript held when this was sent; one more means the host has it. */
  baseline: number;
};

/** The picker's last entry: sign in to a provider, or check the backend's login. */
const CONNECT = "Connect a provider or log in…";

/** A model as the picker lists it: its name, and whose it is. */
const modelLabel = (model: AgentModel) => `${model.name} · ${model.provider}`;

const userMessageCount = (messages: ChatMessage[]) =>
  messages.filter((m) => m.role === "user").length;

const pendingMessage = (text: string, images: ChatImage[]): ChatMessage => ({
  id: "pending",
  role: "user",
  timestamp: Date.now(),
  parts: [
    { type: "text", text },
    ...images.map((image) => ({ type: "image" as const, ...image })),
  ],
});

export type ChatWidgetState = { chatId: string } | undefined;

export const ChatWidget = ({
  ctx,
  state: widgetState,
  isFocused,
}: WidgetProps<ChatWidgetState>) => {
  const chatId = widgetState?.chatId ?? MAIN_CHAT;
  const agent = useMemo(() => ctx.agent.chat(chatId), [ctx, chatId]);
  const prompts = useMemo(() => ctx.agentPrompts.chat(chatId), [ctx, chatId]);
  const { state, messages } = useAgent(agent);
  const transcript = useMemo(() => visibleMessages(messages), [messages]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending | undefined>();
  const [backends, setBackends] = useState<{
    current: string;
    backends: AgentBackendStatus[];
  }>();
  const [setupId, setSetupId] = useState<string>();
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const images = useRef(new Map<number, ChatImage>());
  const nextImageId = useRef(1);
  const pendingCaret = useRef<number | null>(null);
  const running = state?.status === "running";

  useEffect(() => {
    const subscription = agent.onEvent((event) => {
      if (event.type === "messages") {
        stickToBottom.current = true;
        setPending(undefined);
      }
      if (event.type === "notification" && event.level === "error")
        setPending(undefined);
    });
    return () => subscription.dispose();
  }, [agent]);

  useEffect(() => {
    if (pending && userMessageCount(messages) > pending.baseline)
      setPending(undefined);
  }, [messages, pending]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  });

  useEffect(() => {
    if (isFocused) textareaRef.current?.focus();
  }, [isFocused]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (el && pendingCaret.current !== null) {
      el.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  });

  const attachImages = async (
    files: File[],
    selectionStart: number,
    selectionEnd: number,
  ) => {
    try {
      const tokens: string[] = [];
      for (const file of files) {
        const id = nextImageId.current++;
        images.current.set(id, await readImage(file));
        tokens.push(imageToken(id));
      }
      setInput((current) => {
        const before = current.slice(0, selectionStart);
        const after = current.slice(selectionEnd);
        const lead = before && !/\s$/.test(before) ? " " : "";
        const inserted = `${lead}${tokens.join(" ")} `;
        pendingCaret.current = before.length + inserted.length;
        return before + inserted + after;
      });
    } catch (error) {
      ctx.notify(
        `Could not read image: ${error instanceof Error ? error.message : String(error)}`,
        "error",
      );
    }
  };

  const stop = () => {
    ctx.approvals.cancelAll(IN_APP_AGENT);
    return agent.abort();
  };

  const send = async (message?: string) => {
    const text = (message ?? input).trim();
    if (!text) return;
    ctx.approvals.cancelAll(IN_APP_AGENT);
    const ids = [
      ...new Set([...text.matchAll(IMAGE_TOKEN)].map((m) => Number(m[1]))),
    ];
    const attached = ids.flatMap((id) => {
      const image = images.current.get(id);
      return image ? [image] : [];
    });
    setInput("");
    stickToBottom.current = true;
    setPending({
      message: pendingMessage(text, attached),
      stage: "preparing",
      baseline: userMessageCount(messages),
    });
    try {
      const composed = await prompts.compose(text);
      setPending((current) =>
        current
          ? {
              ...current,
              stage: "sending",
              message: pendingMessage(composed.text, attached),
            }
          : current,
      );
      await agent.prompt(composed.text, attached);
      composed.commit();
      for (const id of ids) images.current.delete(id);
    } catch (error) {
      setPending(undefined);
      ctx.notify(
        error instanceof Error ? error.message : String(error),
        "error",
      );
      setInput(text);
    }
  };

  const sendRef = useRef(send);
  sendRef.current = send;
  const ready = state?.status === "idle" || state?.status === "running";
  useEffect(() => {
    if (!ready) return;
    const sendInitial = () => {
      const first = ctx.agentChats.takeInitialMessage(chatId);
      if (first) void sendRef.current(first);
    };
    const subscription = ctx.agentChats.onDidChange(sendInitial);
    sendInitial();
    return () => subscription.dispose();
  }, [ready, ctx, chatId]);

  const failing =
    state?.status === "error" ||
    (!!state && !state.model && state.status !== "starting");
  useEffect(() => {
    if (!failing) return;
    void ctx.agent.listBackends().then(setBackends);
  }, [failing, ctx]);

  const pickSession = async () => {
    const sessions = (await agent.listSessions()).filter(
      (s) => s.path !== state?.sessionFile && s.id !== state?.sessionId,
    );
    if (sessions.length === 0) return ctx.notify("No previous sessions.");
    const labels = sessions.map(
      (s, i) =>
        `${i + 1}. ${new Date(s.modified).toLocaleString()} · ${
          s.name ||
          splitPrompts(s.firstMessage ?? "")
            .text.trim()
            .slice(0, 80) ||
          "(empty)"
        }`,
    );
    const choice = await ctx.dialogs.select("Resume session…", labels);
    const session = sessions[labels.indexOf(choice ?? "")];
    if (session) {
      await agent.switchSession(session.path);
      prompts.reset();
    }
  };

  const pickModel = async () => {
    const models = await agent.listModels();
    const labels = models.map((m) => modelLabel(m));
    const choice = await ctx.dialogs.select("Select model…", [
      ...labels,
      CONNECT,
    ]);
    if (choice === CONNECT) return connect();
    const model = models[labels.indexOf(choice ?? "")];
    if (model) await agent.setModel(model.provider, model.id);
  };

  const connect = async () => {
    try {
      await ctx.activity.track("Connecting the agent", agent.connect());
    } catch (error) {
      ctx.notify(
        error instanceof Error ? error.message : String(error),
        "error",
      );
    }
  };

  const refreshBackends = async () => {
    const result = await ctx.agent.listBackends();
    setBackends(result);
    return result;
  };

  const pickBackend = async () => {
    const { current, backends: list } = await ctx.activity.track(
      "Checking the agents",
      refreshBackends(),
    );
    const choice = await ctx.dialogs.pick(
      "Select agent…",
      list.map((b) => ({
        id: b.id,
        label: b.id === current ? `${b.name} ✓` : b.name,
        subtitle: b.summary,
      })),
    );
    const picked = list.find((b) => b.id === choice?.id);
    if (!picked || picked.id === current) return;
    if (picked.state === "ready") {
      await ctx.agent.selectBackend(picked.id);
      return;
    }
    setSetupId(picked.id);
  };

  const checkSetup = async () => {
    const result = await ctx.activity.track(
      "Checking the agent",
      refreshBackends(),
    );
    const target = setupId ?? result.current;
    const status = result.backends.find((b) => b.id === target);
    if (status?.state !== "ready") return;
    setSetupId(undefined);
    if (target === result.current) await connect();
    else await ctx.agent.selectBackend(target);
  };

  if (!state) {
    return (
      <div className="flex h-full items-center justify-center">
        <ActivityIndicator />
      </div>
    );
  }
  if (setupId || failing) {
    const target = setupId ?? backends?.current;
    const status = backends?.backends.find((b) => b.id === target);
    const forCurrent = !setupId || setupId === backends?.current;
    return (
      <ModelSetup
        status={status}
        backend={state.backend}
        hint={forCurrent ? state.setupHint : undefined}
        error={forCurrent ? state.error : undefined}
        onCheck={() => void checkSetup()}
        onConnect={
          forCurrent && state.backend === "pi"
            ? () => void connect()
            : undefined
        }
        onSwitch={() => {
          setSetupId(undefined);
          void pickBackend();
        }}
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {messages.length === 0 && !pending ? (
          <EmptyState onPick={(text) => setInput(text)} />
        ) : (
          <div className="flex flex-col">
            {transcript.map((message, index) => (
              <div
                key={message.id}
                className={spacing(transcript[index - 1], message)}
              >
                <Message message={message} />
              </div>
            ))}
            {pending && (
              <div className={spacing(transcript.at(-1), pending.message)}>
                <Message message={pending.message} />
              </div>
            )}
          </div>
        )}
        {(pending || running) && (
          <Waiting
            label={
              pending?.stage === "preparing"
                ? "Loading the prompts…"
                : pending
                  ? "Waiting for the agent…"
                  : "Working…"
            }
            skeleton={Boolean(pending) || messages.at(-1)?.role === "user"}
          />
        )}
      </div>
      <div className="shrink-0 border-t p-3">
        <ApprovalCards ctx={ctx} />
        <PromptTags prompts={prompts} />
        <InputGroup className="h-auto items-stretch py-1">
          <InputGroupTextarea
            ref={textareaRef}
            rows={1}
            value={input}
            placeholder={
              running ? "Queue a follow-up… (Esc to stop)" : "Ask me anything…"
            }
            className="h-16 overflow-y-auto"
            onChange={(event) => setInput(event.target.value)}
            onPaste={(event) => {
              const files = imageFiles(event.clipboardData);
              if (files.length === 0) return;
              event.preventDefault();
              const el = event.currentTarget;
              void attachImages(files, el.selectionStart, el.selectionEnd);
            }}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("Files"))
                event.preventDefault();
            }}
            onDrop={(event) => {
              const files = imageFiles(event.dataTransfer);
              if (files.length === 0) return;
              event.preventDefault();
              const el = event.currentTarget;
              void attachImages(files, el.selectionStart, el.selectionEnd);
            }}
            onKeyDown={(event) => {
              const el = event.currentTarget;
              const before = input.slice(0, el.selectionStart);
              const token =
                event.key === "Backspace" &&
                el.selectionStart === el.selectionEnd &&
                before.match(IMAGE_TOKEN_AT_END);
              if (token) {
                event.preventDefault();
                const start = before.length - token[0].length;
                pendingCaret.current = start;
                setInput(input.slice(0, start) + input.slice(el.selectionEnd));
              } else if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void send();
              } else if (event.key === "Escape" && running) {
                event.preventDefault();
                void stop();
              }
            }}
          />
          <InputGroupAddon className="self-end py-1">
            {running && !input.trim() ? (
              <Button
                size="icon"
                title="Stop (Esc)"
                onClick={() => void stop()}
              >
                <Square size={14} />
              </Button>
            ) : (
              <Button
                size="icon"
                title="Send (Enter)"
                disabled={!input.trim()}
                onClick={() => void send()}
              >
                <ArrowUp size={16} />
              </Button>
            )}
          </InputGroupAddon>
        </InputGroup>
        <div className="mt-2 flex items-center gap-1 text-muted-foreground text-xs">
          <button
            type="button"
            className="cursor-pointer truncate rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground"
            title="Change agent"
            aria-label="Agent"
            onClick={() => void pickBackend()}
          >
            {state.backend}
          </button>
          <button
            type="button"
            className="cursor-pointer truncate rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground"
            title="Change model"
            aria-label="Model"
            onClick={() => void pickModel()}
          >
            {state.model ? state.model.name : "no model"}
          </button>
          <div className="flex-1" />
          <Button
            size="icon"
            className="size-6"
            title="Session history"
            disabled={running || !!pending}
            onClick={() =>
              void pickSession().catch((error) =>
                ctx.notify(error.message, "error"),
              )
            }
          >
            <History size={14} />
          </Button>
          <Button
            size="icon"
            className="size-6"
            title="Start new session"
            disabled={running || !!pending}
            onClick={() => ctx.agentChats.open()}
          >
            <Plus size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
};

const Waiting = ({ label, skeleton }: { label: string; skeleton: boolean }) => (
  <div className="mt-2 flex flex-col gap-2 px-1" role="status">
    <div className="flex items-center gap-2 text-muted-foreground text-xs">
      <ActivityIndicator size="xs" /> {label}
    </div>
    {skeleton && (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-1/2" />
      </div>
    )}
  </div>
);

const SUGGESTIONS = [
  "What can you do in Riocomposer?",
  "Add the Prompts widget to this view",
  "Switch to the light theme",
];

const EmptyState = ({ onPick }: { onPick: (text: string) => void }) => (
  <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
    <div>
      <p className="font-medium">Ask me anything</p>
      <p className="text-muted-foreground text-sm">
        I can edit workspace files, adjust your timeline and preview frames. You
        can review file changes before I apply them.
      </p>
    </div>
    <div className="flex w-full max-w-md flex-col gap-2">
      {SUGGESTIONS.map((suggestion) => (
        <button
          key={suggestion}
          type="button"
          className="cursor-pointer rounded-md border px-3 py-2 text-left text-sm hover:bg-muted"
          onClick={() => onPick(suggestion)}
        >
          {suggestion}
        </button>
      ))}
    </div>
  </div>
);
