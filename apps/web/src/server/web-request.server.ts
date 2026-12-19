import type { LiveProjects } from "~/data/project-live";
import type { Db } from "~/db";

import { createAuth, type Auth } from "../lib/auth/auth";

export type WebRequestContext = { auth: Auth; db: Db };

export function createWebRequest(
  openDb: () => Db,
  live: LiveProjects,
  waitUntil: (promise: Promise<unknown>) => void,
): WebRequestContext {
  let db: Db | undefined;
  let auth: Auth | undefined;
  return {
    get db() {
      return (db ??= openDb());
    },
    get auth() {
      return (auth ??= createAuth(this.db, live, waitUntil));
    },
  };
}

export type WebHttpHandler<Param extends string = never> = (input: {
  request: Request;
  context: WebRequestContext;
  params: Record<Param, string>;
}) => Response | Promise<Response>;
