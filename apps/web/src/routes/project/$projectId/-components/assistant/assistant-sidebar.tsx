import { IconSparkles, IconX } from "@tabler/icons-react";
import { Button, buttonVariants } from "@texfolia/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@texfolia/ui/components/empty";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import * as v from "valibot";

import { responseError } from "#/lib/ai/assistant-client";
import { getAssistantConfiguration } from "#/lib/ai/assistant.functions";
import type { AssistantEditor } from "#/lib/ai/editor";
import { type AiConfiguration, aiConfigurationSchema } from "#/lib/ai/schema";
import { lazyPanel } from "#/routes/project/$projectId/-components/lazy-panel";

import { AssistantHistory } from "./assistant-history";

const AssistantChat = lazyPanel("The chat", async () => {
  const { AssistantChat } = await import("./assistant-chat");
  return AssistantChat;
});

type Availability =
  | { kind: "loading" }
  | { kind: "ready"; config: AiConfiguration }
  | { kind: "unavailable"; message: string; upgrade: boolean };

export function AssistantSidebar({
  projectId,
  editor,
  plansUrl,
  open,
  onClose,
  historyOpen,
  historyWidth,
  agentsWidth,
  historyResize,
  onHistoryToggle,
  onShowAgents,
}: {
  historyOpen: boolean;
  historyWidth: number;
  agentsWidth: number;
  /** The resize handle between history and the chat, when both are open. */
  historyResize: ReactNode;
  onHistoryToggle: () => void;
  onShowAgents: () => void;
  projectId: string;
  /** Where to send users whose plan has no assistant. */
  plansUrl: string;
  /** The workspace around the panel. */
  editor: AssistantEditor;
  open: boolean;
  onClose: () => void;
}) {
  const [availability, setAvailability] = useState<Availability>({
    kind: "loading",
  });
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const response = await getAssistantConfiguration({
          data: { projectId },
          signal,
        });
        const body: unknown = await response.json();
        if (signal?.aborted) return;
        if (!response.ok) {
          setAvailability({
            kind: "unavailable",
            message: responseError(
              body,
              "The assistant could not load. Try again.",
            ),
            upgrade: response.status === 403,
          });
          return;
        }
        setAvailability({
          kind: "ready",
          config: v.parse(aiConfigurationSchema, body),
        });
      } catch {
        if (!signal?.aborted)
          setAvailability({
            kind: "unavailable",
            message:
              "The assistant could not connect. Check your connection and try again.",
            upgrade: false,
          });
      }
    },
    [projectId],
  );
  const updateConfiguration = useCallback(
    (config: AiConfiguration) => setAvailability({ kind: "ready", config }),
    [],
  );
  const refreshConfiguration = useCallback(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const abort = new AbortController();
    void load(abort.signal);
    return () => abort.abort();
  }, [load]);
  return (
    <div className="flex h-full min-w-0 max-md:w-full">
      {availability.kind !== "ready" && (
        <>
          {historyOpen && (
            <aside
              aria-label="Agent history"
              style={{ width: historyWidth }}
              className="bg-sidebar flex shrink-0 flex-col border-r"
            >
              <header className="flex h-9 items-center border-b px-2 text-xs">
                Chat history
              </header>
              <p className="text-muted-foreground p-3 text-xs">
                {availability.kind === "loading"
                  ? "Loading history…"
                  : "Chat history requires assistant access."}
              </p>
            </aside>
          )}
          <aside
            aria-label="AI assistant"
            hidden={!open}
            style={{ width: agentsWidth }}
            className="bg-sidebar text-sidebar-foreground relative flex h-full min-w-0 flex-col max-md:w-full! [&[hidden]]:hidden"
          >
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Close assistant"
              title="Close assistant"
              className="absolute top-2 right-2 z-10"
              onClick={onClose}
            >
              <IconX />
            </Button>
            {availability.kind === "loading" && (
              <div className="flex flex-1 items-center justify-center p-6">
                <p role="status" className="text-muted-foreground text-xs">
                  Loading assistant…
                </p>
              </div>
            )}
            {availability.kind === "unavailable" && (
              <Empty className="gap-3 p-6">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <IconSparkles aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle className="text-sm font-medium">
                    AI assistant
                  </EmptyTitle>
                  <EmptyDescription className="text-xs">
                    {availability.message}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  {availability.upgrade ? (
                    <a
                      href={plansUrl}
                      className={buttonVariants({ size: "sm" })}
                    >
                      View Pro plans
                    </a>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void load()}
                    >
                      Try again
                    </Button>
                  )}
                </EmptyContent>
              </Empty>
            )}
          </aside>
        </>
      )}
      {availability.kind === "ready" && (
        <AssistantHistory
          projectId={projectId}
          prompt={editor.prompt}
          historyOpen={historyOpen}
          historyWidth={historyWidth}
          agentsOpen={open}
          agentsWidth={agentsWidth}
          onHistoryToggle={onHistoryToggle}
          historyResize={historyResize}
          onShowAgents={onShowAgents}
          onCloseAgents={onClose}
        >
          <AssistantChat
            projectId={projectId}
            editor={editor}
            config={availability.config}
            onConfiguration={updateConfiguration}
            refresh={refreshConfiguration}
          />
        </AssistantHistory>
      )}
    </div>
  );
}
