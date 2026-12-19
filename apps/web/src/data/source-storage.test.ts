import { expect, test } from "bun:test";

import { checkProjectQuota } from "~/data/source-storage.server";
import { mebibyte } from "~/lib/billing/plans";

// A transaction whose project already holds `usedBytes` and whose owner pays
// for `plan`, counting the subscription lookups.
function quotaTransaction(usedBytes: number, plan: "free" | "pro") {
  const calls = { subscriptions: 0, projects: 0 };
  const tx = {
    select: () => ({
      from: () => ({ where: async () => [{ bytes: String(usedBytes) }] }),
    }),
    query: {
      project: {
        findFirst: async () => {
          calls.projects++;
          return { ownerId: "owner", organizationId: null };
        },
      },
      subscription: {
        findMany: async () => {
          calls.subscriptions++;
          return plan === "pro" ? [{ periodEnd: null }] : [];
        },
      },
    },
  };
  return {
    tx: tx as unknown as Parameters<typeof checkProjectQuota>[0],
    calls,
  };
}

const owner = { id: "project", ownerId: "owner", organizationId: null };

test("a change within the Free limits skips the subscription lookup", async () => {
  const { tx, calls } = quotaTransaction(mebibyte, "free");
  await checkProjectQuota(tx, owner, {
    previousSize: 10n,
    sizeBytes: 20n,
  });

  expect(calls).toEqual({ subscriptions: 0, projects: 0 });
});

test("a shrinking file needs no queries", async () => {
  const { tx, calls } = quotaTransaction(100 * mebibyte, "free");
  await checkProjectQuota(tx, owner, { previousSize: 20n, sizeBytes: 10n });

  expect(calls).toEqual({ subscriptions: 0, projects: 0 });
});

test("a change past the Free limits checks the owner's plan", async () => {
  const big = BigInt(6 * mebibyte);
  const free = quotaTransaction(0, "free");

  await expect(
    checkProjectQuota(free.tx, owner, { previousSize: 0n, sizeBytes: big }),
  ).rejects.toThrow(/File exceeds 5 MiB/);
  expect(free.calls).toEqual({ subscriptions: 1, projects: 0 });

  const pro = quotaTransaction(0, "pro");
  await checkProjectQuota(pro.tx, owner, { previousSize: 0n, sizeBytes: big });

  expect(pro.calls).toEqual({ subscriptions: 1, projects: 0 });

  const full = quotaTransaction(25 * mebibyte, "free");

  await expect(
    checkProjectQuota(full.tx, owner, { previousSize: 0n, sizeBytes: 1n }),
  ).rejects.toThrow(/Project exceeds 25 MiB/);
});
