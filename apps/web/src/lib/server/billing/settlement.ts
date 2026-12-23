import {
  lockOrganizationWallet,
  refillWallet,
  settleOutstandingUsage,
} from "#lib/server/billing/ledger.ts";
import {
  accountForStorage,
  listStorageAccounts,
} from "#lib/server/billing/storage.ts";
import { getStripeClient } from "#lib/server/billing/stripe-client.ts";
import type { Db } from "#lib/server/db/index.ts";

/** Charges stored bytes, and usage whose settlement failed the first time. */
export async function settleBilling(db: Db) {
  await settleOutstandingUsage(db, getStripeClient());
  let cursor = "";
  let failures = 0;
  for (;;) {
    const accounts = await listStorageAccounts(db, cursor, 100);
    if (!accounts.length) break;
    for (const { id } of accounts) {
      cursor = id;
      try {
        const result = await db.transaction(async (tx) => {
          await lockOrganizationWallet(tx, id);
          return accountForStorage(tx, id);
        });
        if (result.ok && (result.settledNanos > 0n || !result.fullyFunded))
          await refillWallet(db, id, getStripeClient());
      } catch (error) {
        failures++;
        console.error("Storage billing failed", id, error);
      }
    }
  }
  if (failures)
    throw new Error(`Storage billing failed for ${failures} organizations.`);
}
