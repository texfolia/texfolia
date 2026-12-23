import type { S3Client } from "@aws-sdk/client-s3";
import type { User } from "better-auth";

import type { Auth } from "#lib/server/auth.ts";
import type { Db } from "#lib/server/db/index.ts";

declare global {
  /** What only the runtime Worker is bound to. */
  interface RuntimeEnv extends Cloudflare.Env {
    AI?: Ai;
  }

  namespace App {
    interface Locals {
      bindings?: Cloudflare.Env;
      db: Db;
      auth: Auth;
      user?: User;
      s3: S3Client;
    }
  }
}

export {};
