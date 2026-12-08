import { expect, test } from "bun:test";

import { hasSessionCookie } from "./session-cookie";

test("hasSessionCookie is false when no cookie header or no session token is present", () => {
  expect(hasSessionCookie(new Headers())).toBe(false);
  expect(hasSessionCookie(new Headers({ cookie: "theme=dark; other=1" }))).toBe(
    false,
  );
  expect(
    hasSessionCookie(
      new Headers({ cookie: "better-auth.session_token=; theme=dark" }),
    ),
  ).toBe(false);
  expect(
    hasSessionCookie(
      new Headers({ cookie: "not-better-auth.session_token=abc" }),
    ),
  ).toBe(false);
});

test("hasSessionCookie matches standard and __Secure Better Auth session cookies", () => {
  expect(
    hasSessionCookie(
      new Headers({ cookie: "theme=dark; better-auth.session_token=tok123" }),
    ),
  ).toBe(true);
  expect(
    hasSessionCookie(
      new Headers({
        cookie: "__Secure-better-auth.session_token=tok123; other=1",
      }),
    ),
  ).toBe(true);
});
