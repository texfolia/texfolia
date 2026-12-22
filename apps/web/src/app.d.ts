import type { Session, User } from "better-auth";

import type { Auth } from "#lib/server/auth.ts";
import type { Db } from "#lib/server/db/index.ts";
import type { ObjectBucket } from "#lib/server/storage.ts";

interface RateLimitBinding {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

export interface CloudflareBindings {
  DATABASE_URL?: string;
  AI?: Ai;
  AI_FIXTURE_URL?: string;
  HYPERDRIVE?: { connectionString: string };
  SOURCES?: R2Bucket;
  BUILD_ARTIFACTS?: R2Bucket;
  COLLABORATION?: DurableObjectNamespace;
  EMAIL?: { send(message: unknown): Promise<unknown> };
  COMPILE_LIMIT?: RateLimitBinding;
  MCP_REQUESTS?: RateLimitBinding;
  MCP_PROJECT_CREATES?: RateLimitBinding;
  MCP_COMPILES?: RateLimitBinding;
}

declare global {
  namespace App {
    interface Locals {
      bindings?: CloudflareBindings;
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
