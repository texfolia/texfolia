// Imported by vite.config.ts too, so it must not use the #/ path alias.

/**
 * Sign-in can't work without these. If one is missing, the app would still start
 * and only fail when someone tries to sign in, so the dev server and createAuth
 * refuse to start instead. apps/web/.env.example describes each one.
 */
export const authEnvNames = [
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "TURNSTILE_SECRET",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GITLAB_CLIENT_ID",
  "GITLAB_CLIENT_SECRET",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
] as const;

/** Built into the browser bundle, so only the dev server can check it. */
export const browserAuthEnvNames = ["VITE_TURNSTILE_SITE_KEY"] as const;

export type AuthEnv = Record<(typeof authEnvNames)[number], string>;

export function assertEnv(
  env: Record<string, string | undefined>,
  names: readonly string[],
) {
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length > 0)
    throw new Error(
      `Sign-in is not configured. Set ${missing.join(", ")} (see apps/web/.env.example).`,
    );
}

export function readAuthEnv(env: Record<string, string | undefined>): AuthEnv {
  assertEnv(env, authEnvNames);
  return Object.fromEntries(
    authEnvNames.map((name) => [name, env[name]!.trim()]),
  ) as AuthEnv;
}
