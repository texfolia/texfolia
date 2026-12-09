// Imported by vite.config.ts too, so it must not use the #/ path alias.

/**
 * Sign-in can't work without these. If one is missing, the app would still start
 * and only fail when someone tries to sign in, so the dev server and createAuth
 * refuse to start instead. apps/web/.env.example describes each one.
 */
const authEnvNames = [
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "TURNSTILE_SECRET",
] as const;

/** Built into the browser bundle, so only the dev server can check it. */
export const browserAuthEnvNames = ["VITE_TURNSTILE_SITE_KEY"] as const;

const oauthProviders = ["github", "google", "gitlab", "microsoft"] as const;
export type OAuthProvider = (typeof oauthProviders)[number];

const localHostnames = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The public secret in apps/web/.env.example, accepted only on localhost. */
export const localAuthSecret = "local-development-secret-not-for-deployment";

export type AuthEnv = Record<(typeof authEnvNames)[number], string> & {
  /** Providers with credentials. Locally, any may be left out. */
  socialProviders: Partial<
    Record<OAuthProvider, { clientId: string; clientSecret: string }>
  >;
};

/**
 * Reads the sign-in settings, or throws one error naming all that are missing.
 * On localhost an OAuth provider may be left out entirely; its button then says
 * the provider is unavailable. Everywhere else all four are required. A
 * provider with only one of its two settings is always an error.
 */
export function readAuthEnv(
  env: Record<string, string | undefined>,
  extraNames: readonly string[] = [],
): AuthEnv {
  const value = (name: string) => env[name]?.trim() || undefined;
  const missing: string[] = [...authEnvNames, ...extraNames].filter(
    (name) => !value(name),
  );
  const url = value("BETTER_AUTH_URL");
  // Without a usable URL that is the error to fix first.
  const local =
    url === undefined ||
    !URL.canParse(url) ||
    localHostnames.has(new URL(url).hostname);
  const socialProviders: AuthEnv["socialProviders"] = {};
  for (const provider of oauthProviders) {
    const idName = `${provider.toUpperCase()}_CLIENT_ID`;
    const secretName = `${provider.toUpperCase()}_CLIENT_SECRET`;
    const clientId = value(idName);
    const clientSecret = value(secretName);
    if (clientId && clientSecret)
      socialProviders[provider] = { clientId, clientSecret };
    else if (clientId || clientSecret || !local)
      missing.push(...[idName, secretName].filter((name) => !value(name)));
  }
  if (!local && value("BETTER_AUTH_SECRET") === localAuthSecret)
    throw new Error(
      "BETTER_AUTH_SECRET is the public local default. Generate one with: openssl rand -base64 32",
    );
  if (missing.length > 0)
    throw new Error(
      `Sign-in is not configured. Set ${missing.join(", ")} (see apps/web/.env.example).`,
    );
  return {
    BETTER_AUTH_SECRET: value("BETTER_AUTH_SECRET")!,
    BETTER_AUTH_URL: url!,
    TURNSTILE_SECRET: value("TURNSTILE_SECRET")!,
    socialProviders,
  };
}
