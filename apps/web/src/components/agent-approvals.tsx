import { Bot } from "@lucide/solid";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/solid/alert-dialog";
import { createSignal, onSettled, Show } from "solid-js";

import {
  connectAgent,
  setApprovalHost,
  type ApprovalRequest,
} from "~/lib/agent/bridge";

import styles from "./agent-approvals.module.css";

function actionName(request: ApprovalRequest) {
  const { step } = request;
  const target = step.label ?? step.component;
  const pressed = typeof step.args[0] === "string" ? step.args[0] : undefined;
  return step.action === "press" ? (pressed ?? target) : target;
}

export function AgentApprovals() {
  const [queue, setQueue] = createSignal<ApprovalRequest[]>([]);
  const current = () => queue()[0];

  const settle = (request: ApprovalRequest, approved: boolean) => {
    request.answer(approved);
    setQueue((items) => items.filter((item) => item !== request));
  };

  onSettled(() => {
    setApprovalHost((request) => {
      setQueue((items) => [...items, request]);
      request.signal.addEventListener("abort", () => settle(request, false), {
        once: true,
      });
    });
    connectAgent();
    return () => setApprovalHost(undefined);
  });

  return (
    <AlertDialog
      open={Boolean(current())}
      onOpenChange={(open, details) => {
        const request = current();
        if (!open && request)
          settle(request, details.returnValue === "confirm");
      }}
    >
      <AlertDialogBackdrop />
      <AlertDialogContent class={styles.approval} data-agent-hidden>
        <Show when={current()}>
          {(request) => (
            <>
              <div class="flex items-start gap-2.5">
                <span class={styles.approvalIcon} aria-hidden="true">
                  <Bot />
                </span>
                <AlertDialogTitle>
                  Allow the agent to use “{actionName(request())}”?
                </AlertDialogTitle>
              </div>
              <AlertDialogDescription>
                {request().step.confirm}
              </AlertDialogDescription>
              <div class="flex justify-end gap-2 pt-1">
                <AlertDialogClose>Don’t allow</AlertDialogClose>
                <AlertDialogClose data-variant="solid" value="confirm">
                  Allow once
                </AlertDialogClose>
              </div>
            </>
          )}
        </Show>
      </AlertDialogContent>
    </AlertDialog>
  );
}
