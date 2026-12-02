import {
  mebibyte,
  type ProductPlan,
  publicPlanLimits,
} from "@texfolia/contracts/plans";

export const planUpgradePrompt = "Compare plans to upgrade.";

export function sourceLimitMessage(
  plan: ProductPlan,
  kind: "file" | "project",
) {
  const limits = publicPlanLimits[plan];
  const bytes =
    kind === "file" ? limits.sourceFileBytes : limits.sourceProjectBytes;
  const subject = kind === "file" ? "File" : "Project";
  return `${subject} exceeds ${bytes / mebibyte} MiB. ${plan === "free" ? planUpgradePrompt : kind === "file" ? "Choose a smaller file." : "Remove some files and try again."}`;
}

export function collaboratorLimitMessage(limit: number, plan: ProductPlan) {
  return `This project has reached its limit of ${limit} collaborators. Ask the project owner to free up a spot. ${plan === "free" ? planUpgradePrompt : ""}`.trimEnd();
}

export function compileLimitMessage(message: string, plan: ProductPlan) {
  return plan === "free"
    ? message.replace(/[.!?]?$/, ". ") + planUpgradePrompt
    : message;
}
