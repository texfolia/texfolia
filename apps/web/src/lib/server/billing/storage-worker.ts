import {
  lockOrganizationWallet,
  refillWallet,
  settleOutstandingUsage,
} from "#lib/server/billing/ledger.ts";
import {
  accountForStorage,
  listStorageAccounts,
} from "#lib/server/billing/storage.ts";
import { createDb } from "#lib/server/db/index.ts";

interface StorageWorkerEnv {
  HYPERDRIVE?: { connectionString: string };
  DATABASE_URL?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}

export async function settleStorageUsage(
  _event: ScheduledController,
  env: StorageWorkerEnv,
) {
  const connectionString = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
  if (!connectionString)
    throw new Error("Storage billing needs a database connection.");
  const db = await createDb(connectionString);
  const { createStripeClient } = await import("#lib/server/billing/stripe.ts");
  const stripe = createStripeClient(
    env.STRIPE_SECRET_KEY,
    env.STRIPE_WEBHOOK_SECRET,
  );
  let cursor = "";
  let failures = 0;
  try {
    await settleOutstandingUsage(db, stripe);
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
          if (result.ok && (result.settledNanos > 0n || !result.fullyFunded)) {
            await refillWallet(db, id, stripe);
          }
        } catch (error) {
          failures++;
          console.error("Storage billing failed", id, error);
        }
      }
    }
    if (failures)
      throw new Error(`Storage billing failed for ${failures} organizations.`);
  } finally {
    await db.$client.end();
  }
}
