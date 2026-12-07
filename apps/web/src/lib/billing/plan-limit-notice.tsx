import { planUpgradePrompt } from "#/lib/billing/plan-limit-messages";

export function PlanLimitNotice({ message }: { message: string }) {
  if (!message.endsWith(planUpgradePrompt)) return message;
  return (
    <>
      {message.slice(0, -planUpgradePrompt.length)}
      <a href="/pricing" className="underline">
        {planUpgradePrompt}
      </a>
    </>
  );
}
