import { expect, test } from "bun:test";

import { createDb } from "@texfolia/db";

import { createAuth } from "./auth";
import { localAuthSecret, readAuthEnv } from "./auth-env";

const local = {
  BETTER_AUTH_SECRET: "secret",
  BETTER_AUTH_URL: "http://localhost:3000",
  TURNSTILE_SECRET: "turnstile",
};
const providers = Object.fromEntries(
  ["GITHUB", "GOOGLE", "GITLAB", "MICROSOFT"].flatMap((provider) => [
    [`${provider}_CLIENT_ID`, `${provider.toLowerCase()}-id`],
    [`${provider}_CLIENT_SECRET`, `${provider.toLowerCase()}-secret`],
  ]),
);

// NAT-559: with no apps/web/.env the app started, then every sign-in returned
// 500 ("OAuth provider requires clientId", Turnstile "Missing secret key").
test("missing sign-in settings are named before anything starts", () => {
  expect(() => readAuthEnv({})).toThrow(
    "Sign-in is not configured. Set BETTER_AUTH_SECRET, BETTER_AUTH_URL, TURNSTILE_SECRET (see apps/web/.env.example).",
  );
  expect(() =>
    readAuthEnv({ ...local, TURNSTILE_SECRET: " " }, [
      "VITE_TURNSTILE_SITE_KEY",
    ]),
  ).toThrow("Set TURNSTILE_SECRET, VITE_TURNSTILE_SITE_KEY (see");
});

test("OAuth providers are optional on localhost, one at a time", () => {
  expect(readAuthEnv(local).socialProviders).toEqual({});
  expect(
    readAuthEnv({
      ...local,
      GITHUB_CLIENT_ID: " github-id ",
      GITHUB_CLIENT_SECRET: "github-secret",
    }).socialProviders,
  ).toEqual({
    github: { clientId: "github-id", clientSecret: "github-secret" },
  });
  // Half a provider is a mistake, not a choice.
  expect(() =>
    readAuthEnv({ ...local, GITLAB_CLIENT_ID: "gitlab-id" }),
  ).toThrow("Set GITLAB_CLIENT_SECRET (see");
});

test("every OAuth provider is required off localhost", () => {
  const deployed = { ...local, BETTER_AUTH_URL: "https://app.texfolia.com" };

  expect(() =>
    readAuthEnv({ ...deployed, ...providers, MICROSOFT_CLIENT_ID: "" }),
  ).toThrow("Set MICROSOFT_CLIENT_ID (see");
  expect(
    Object.keys(readAuthEnv({ ...deployed, ...providers }).socialProviders),
  ).toEqual(["github", "google", "gitlab", "microsoft"]);
});

test("the example's local secret works only on localhost", async () => {
  const example = await Bun.file(
    new URL("../../../.env.example", import.meta.url),
  ).text();

  expect(example).toContain(`BETTER_AUTH_SECRET=${localAuthSecret}\n`);

  const secret = { BETTER_AUTH_SECRET: localAuthSecret };

  expect(readAuthEnv({ ...local, ...secret }).BETTER_AUTH_SECRET).toBe(
    localAuthSecret,
  );
  expect(() =>
    readAuthEnv({
      ...local,
      ...providers,
      ...secret,
      BETTER_AUTH_URL: "https://app.texfolia.com",
    }),
  ).toThrow("BETTER_AUTH_SECRET is the public local default");
});

test("createAuth refuses to build without sign-in settings", () => {
  const names = [...Object.keys(local), ...Object.keys(providers)];
  const previous = names.map((name) => [name, process.env[name]] as const);
  for (const name of names) delete process.env[name];
  Object.assign(process.env, local, { BETTER_AUTH_SECRET: "" });
  try {
    expect(() =>
      createAuth(createDb("postgres://unused:unused@localhost/unused")),
    ).toThrow("Set BETTER_AUTH_SECRET (see");
  } finally {
    for (const [name, value] of previous)
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
});
