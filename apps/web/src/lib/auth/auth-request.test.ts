import { expect, test } from "bun:test";

import { createDb, type Db } from "~/db";

import { createWebRequest } from "../../server/web-request.server";

const env = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "request-auth-test-secret-at-least-32-characters",
  STRIPE_SECRET_KEY: "sk_test_request_auth",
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

test("web requests initialize auth lazily and isolate concurrent database lookups", async () => {
  const previous = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, env);
  try {
    const channel = {
      getByName() {
        throw new Error("unexpected live access");
      },
    };
    const opened: string[] = [];
    const request = (name: string) =>
      createWebRequest(
        () => {
          opened.push(name);
          return namedDb(name);
        },
        { collaboration: channel, builds: channel },
        () => {},
      );
    const first = request("one");
    const second = request("two");

    expect(opened).toEqual([]);
    expect(first.auth).toBe(first.auth);
    expect(opened).toEqual(["one"]);
    expect(first.auth).not.toBe(second.auth);

    const lookup = async (web: typeof first) => {
      const context = await web.auth.$context;
      return context.internalAdapter.findUserByEmail("user@example.com");
    };
    const [one, two] = await Promise.allSettled([
      lookup(first),
      lookup(second),
    ]);

    expect(one).toMatchObject({ reason: { message: "queried one" } });
    expect(two).toMatchObject({ reason: { message: "queried two" } });
    expect(opened).toEqual(["one", "two"]);
  } finally {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});
