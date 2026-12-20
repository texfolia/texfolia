import type { Session, User } from "better-auth";

import type { Auth } from "#lib/server/auth.ts";
import type { Db } from "#lib/server/db/index.ts";
import type { ObjectBucket } from "#lib/server/storage.ts";

export interface CloudflareBindings {
  HYPERDRIVE?: { connectionString: string };
  SOURCES?: R2Bucket;
  BUILD_ARTIFACTS?: R2Bucket;
  COLLABORATION?: DurableObjectNamespace;
  BUILDS?: DurableObjectNamespace;
  COMPILE_USAGE?: DurableObjectNamespace;
  AGENTS?: DurableObjectNamespace;
  EMAIL?: { send(message: unknown): Promise<void> };
}

declare global {
  namespace App {
    interface Locals {
      db: Db;
      auth: Auth;
      user?: User;
      session?: Session;
      sources: ObjectBucket;
      artifacts: ObjectBucket;
    }

    interface Platform {
      env?: CloudflareBindings;
      ctx?: ExecutionContext;
    }
  }
}

export {};
