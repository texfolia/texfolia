import { expect, test } from "bun:test";

import { createDb, type Db } from "@texfolia/db";

import { sharedAuth, withAuthRequest } from "./auth";

const env = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "shared-auth-test-secret-at-least-32-characters",
  STRIPE_SECRET_KEY: "sk_test_shared_auth",
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
};

// A database that names itself in the error of every query.
function namedDb(name: string): Db {
  const db = createDb("postgres://unused:unused@localhost/unused");
  return new Proxy(db, {
    get(target, key) {
      if (key === "select" || key === "query")
        throw new Error(`queried ${name}`);
      return Reflect.get(target, key);
    },
  });
}

// NAT-571: one auth instance per isolate. Each request's calls must reach that
// request's database, even while another request's calls are in flight.
test("the shared instance uses the database of the request it serves", async () => {
  const previous = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, env);
  try {
    const auth = sharedAuth();

    expect(sharedAuth()).toBe(auth);

    const context = await withAuthRequest({ db: namedDb("first") }, () =>
      Promise.resolve(auth.$context),
    );
    const lookup = (name: string) =>
      withAuthRequest({ db: namedDb(name) }, async () => {
        // Let the other request's lookup start before this one queries.
        await Promise.resolve();
        return context.internalAdapter.findUserByEmail(`${name}@example.com`);
      });
    const [one, two] = await Promise.allSettled([lookup("one"), lookup("two")]);

    expect(one).toMatchObject({ reason: { message: "queried one" } });
    expect(two).toMatchObject({ reason: { message: "queried two" } });
    await expect(
      context.internalAdapter.findUserByEmail("none@example.com"),
    ).rejects.toThrow("Auth used outside withAuthRequest");
  } finally {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});
