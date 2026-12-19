import type { Db } from "~/db";
import { usagePrices } from "~/lib/billing/plans";
import { msPerHour, scaleCost, unitRate } from "~/lib/billing/prepaid-pricing";
import { compilePolicy, type Plan } from "~/lib/builds/limits";

import {
  billingPeriod,
  type BillingScope,
  reservePrepaidUsage,
  settlePrepaidUsage,
} from "./prepaid.server";

export async function compileBillingScope(
  db: Db,
  userId: string,
  projectId?: string,
): Promise<BillingScope> {
  const personal = { referenceId: userId, organization: false };
  if (!projectId) return personal;
  const project = await db.query.project.findFirst({
    where: { id: projectId },
    columns: { organizationId: true },
  });
  if (!project?.organizationId) return personal;
  const organization = {
    referenceId: project.organizationId,
    organization: true,
  };
  const [membership, period] = await Promise.all([
    db.query.member.findFirst({
      where: { userId, organizationId: organization.referenceId },
      columns: { id: true },
    }),
    billingPeriod(db, organization, new Date()),
  ]);
  return membership && period.plan === "team" ? organization : personal;
}

export async function prepaidCompileAdmission(
  db: Db,
  request: { userId: string; plan: Plan; jobId: string; projectId?: string },
  checkOnly: boolean,
) {
  const scope = await compileBillingScope(
    db,
    request.userId,
    request.projectId,
  );
  const units = BigInt(compilePolicy(request.plan).timeoutMs);
  const rate = unitRate(usagePrices.compilePerHourUsd);
  const id = `compile:${crypto.randomUUID()}`;
  const { units: allowed } = await db.transaction((tx) =>
    reservePrepaidUsage(
      tx,
      scope,
      {
        id,
        meter: "compile",
        userId: request.userId,
        projectId: request.projectId,
        details: { jobId: request.jobId },
        units,
        cost: scaleCost(rate, units, msPerHour),
        holdMs: Number(units) + 5 * 60_000,
      },
      { checkOnly },
    ),
  );
  return { id, timeoutMs: Number(allowed), rate };
}

export type CompileSettlement = { id: string; units: bigint; cost: bigint };

export function settleCompileUsage(
  db: Db,
  { id, units, cost }: CompileSettlement,
) {
  return db.transaction((tx) => settlePrepaidUsage(tx, id, units, cost));
}
