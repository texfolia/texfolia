import { and, eq } from "drizzle-orm";
import webHttp from "isomorphic-git/http/web";

import type { Auth } from "#lib/server/auth.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { account } from "#lib/server/db/schema.ts";

export const http: typeof webHttp = {
  async request(options) {
    const response = await webHttp.request({
      ...options,
      fetchOptions: { ...options.fetchOptions, redirect: "manual" },
    });
    if (response.statusCode >= 300 && response.statusCode < 400) {
      throw new Error(
        "The remote redirected the request. Use its current repository URL.",
      );
    }
    return response;
  },
};

export function parseGitRemote(value: string) {
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  ) {
    throw new Error("Enter an HTTPS GitHub or GitLab repository URL.");
  }
  const provider =
    url.hostname === "github.com"
      ? "github"
      : url.hostname === "gitlab.com"
        ? "gitlab"
        : null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (
    !provider ||
    parts.length < 2 ||
    (provider === "github" && parts.length !== 2) ||
    parts.some((part) => !/^[\w.-]+$/.test(part))
  ) {
    throw new Error("Enter an HTTPS GitHub or GitLab repository URL.");
  }
  return { provider, url: `https://${url.hostname}/${parts.join("/")}` };
}

export async function gitRemoteAuth(
  db: Db | Transaction,
  auth: Auth,
  userId: string | undefined,
  remoteUrl: string,
) {
  const { provider } = parseGitRemote(remoteUrl);
  if (!userId) return {};
  const [connected] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, provider)))
    .limit(1);
  if (!connected) return {};
  try {
    const credentials = await auth.api.getAccessToken({
      body: {
        accountId: connected.id,
        userId,
      },
    });
    if (!credentials.accessToken) return {};
    return {
      onAuth: () => ({
        username: provider === "github" ? "x-access-token" : "oauth2",
        password: credentials.accessToken,
      }),
    };
  } catch {
    throw new Error(
      `Reconnect ${provider === "github" ? "GitHub" : "GitLab"} in Settings to use your account with this repository.`,
    );
  }
}
