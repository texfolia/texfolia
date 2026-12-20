// eslint-disable-next-line no-control-regex -- Redirect targets must reject control characters.
const redirectTarget = /^\/(?!\/)[^\u0000- \\]*$/;

// Always return the keys: the router keeps raw search values a validator omits.
export function authSearch({ redirectTo, error }: Record<string, unknown>): {
  redirectTo?: string;
  error?: string;
} {
  return {
    redirectTo:
      redirectTo === undefined ||
      (typeof redirectTo === "string" && redirectTarget.test(redirectTo))
        ? redirectTo
        : "/projects",
    error: typeof error === "string" ? error : undefined,
  };
}

export function loginPath(redirectTo: string) {
  const search = new URLSearchParams({
    redirectTo: authSearch({ redirectTo }).redirectTo ?? "/projects",
  });
  return `/login?${search}`;
}
