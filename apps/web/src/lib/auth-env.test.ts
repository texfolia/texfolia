import { expect, test } from "bun:test";

import { createDb } from "@texfolia/db";

import { createAuth } from "./auth";
import { authEnvNames, readAuthEnv } from "./auth-env";

const complete = Object.fromEntries(
  authEnvNames.map((name) => [name, `${name.toLowerCase()}-value`]),
);

// NAT-559: with no apps/web/.env the app started, then every sign-in returned
// 500 ("OAuth provider requires clientId", Turnstile "Missing secret key").
test("missing sign-in settings are named before anything starts", () => {
  expect(() => readAuthEnv({})).toThrow(
    `Sign-in is not configured. Set ${authEnvNames.join(", ")} (see apps/web/.env.example).`,
  );
  expect(() =>
    readAuthEnv({ ...complete, GITHUB_CLIENT_ID: " ", TURNSTILE_SECRET: "" }),
  ).toThrow("Set TURNSTILE_SECRET, GITHUB_CLIENT_ID (see");
  expect(
    readAuthEnv({ ...complete, BETTER_AUTH_URL: " http://x " }).BETTER_AUTH_URL,
  ).toBe("http://x");
});

test("createAuth refuses to build without a provider's credentials", () => {
  const previous = authEnvNames.map(
    (name) => [name, process.env[name]] as const,
  );
  Object.assign(process.env, complete, {
    BETTER_AUTH_URL: "http://localhost:3000",
  });
  delete process.env.MICROSOFT_CLIENT_SECRET;
  try {
    expect(() =>
      createAuth(createDb("postgres://unused:unused@localhost/unused")),
    ).toThrow("Set MICROSOFT_CLIENT_SECRET (see");
  } finally {
    for (const [name, value] of previous)
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
});
