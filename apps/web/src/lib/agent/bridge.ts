import {
  createAgent,
  registerTools,
  type AgentAction,
} from "@ui-sdk/solid/agent";

export type ApprovalRequest = {
  step: AgentAction;
  signal: AbortSignal;
  answer: (approved: boolean) => void;
};

type ApprovalHost = (request: ApprovalRequest) => void;

let host: ApprovalHost | undefined;
let agent: ReturnType<typeof createAgent> | undefined;

/** Shows each step a page marked with `data-agent-confirm` to the person. */
export function setApprovalHost(next: ApprovalHost | undefined) {
  host = next;
}

function askThePerson(step: AgentAction, signal: AbortSignal) {
  const show = host;
  if (!show) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const answer = (approved: boolean) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      resolve(approved);
    };
    const cancel = () => answer(false);
    signal.addEventListener("abort", cancel, { once: true });
    show({ step, signal, answer });
  });
}

/**
 * The page's ui-sdk components as `snapshot`, `query` and `act`, for an agent
 * the browser brings through WebMCP or one the app runs. Browser only.
 */
export function connectAgent() {
  if (agent) return agent;
  agent = createAgent({
    allow: (step, { signal }) =>
      step.confirm ? askThePerson(step, signal) : true,
  });
  // The bridge's own allow already asks the person, so asking here would ask twice.
  registerTools(agent, { allow: () => true });
  if (import.meta.env.DEV) Object.assign(globalThis, { texfoliaAgent: agent });
  return agent;
}
