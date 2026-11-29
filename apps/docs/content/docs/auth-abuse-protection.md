---
title: Public auth abuse protection
---

Auth is configured in `apps/web/src/lib/auth.ts` using Better Auth's
built-in flows only. The login page supports email and password, passkeys
(WebAuthn, including Conditional UI), and GitHub, Google, GitLab, and Microsoft
OAuth, with optional TOTP two-factor authentication and single-use recovery
backup codes. Email and password accounts must verify their address by link
before they can sign in. Stripe customers are created at checkout, not at
sign-up, so unverified accounts never reach Stripe.

All paths below are relative to `/api/auth`. This inventory covers the
unauthenticated HTTP routes in Better Auth 1.7.15 and the configured plugins.

| Method and path                                                                     | Side effects and controls                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/sign-up/email`                                                               | Creates an unverified account and sends a verification link. No session until the link is opened. Requires Turnstile. Three requests per IP and path in 10 seconds. An existing address gets the same response and no email.                    |
| POST `/sign-in/email`                                                               | Password verification and session creation. Requires Turnstile. Three requests per IP and path in 10 seconds. Unverified accounts get `EMAIL_NOT_VERIFIED` and a fresh verification link. Returns a 2FA challenge when 2FA is enabled.          |
| POST `/send-verification-email`                                                     | Resends a verification link to an unverified account. Requires Turnstile. Unknown and verified addresses get the same response and no email.                                                                                                    |
| POST `/request-password-reset`                                                      | Sends a reset link to an existing account. Requires Turnstile. Unknown addresses get the same response and no email.                                                                                                                            |
| GET `/verify-email`, GET `/reset-password/:token`, POST `/reset-password`           | Complete a verification or reset with a signed or stored, single-use token that expires after one hour. A reset revokes every session. Use the default rate limit.                                                                              |
| POST `/sign-in/social`                                                              | Starts OAuth or verifies a provider ID token. Three requests per IP and path in 10 seconds.                                                                                                                                                     |
| GET/POST `/callback/:id`                                                            | Completes OAuth using provider proof and the OAuth state flow. Better Auth's `twoFactor` plugin does not challenge OAuth sign-ins. Uses the default rate limit.                                                                                 |
| POST `/two-factor/verify-totp`, `/two-factor/verify-backup-code`                    | Completes a pending 2FA challenge using a signed `two_factor` cookie and stored verification token. Three requests per IP and path in 10 seconds, 5 attempts per challenge, and temporary account lockout after 10 consecutive failures.        |
| GET `/passkey/generate-authenticate-options`, POST `/passkey/verify-authentication` | Issues a single-use WebAuthn challenge and verifies a cryptographic passkey assertion scoped to the app origin (`rpID` / `origin` from `BETTER_AUTH_URL`). No email or account creation. Ten requests per IP and path in 60 seconds.            |
| GET `/get-session`, POST `/sign-out`, GET `/error`                                  | Session lookup/refresh, session removal, or error redirect. No email or customer creation. Uses the default rate limit, except that `/get-session` has none.                                                                                    |
| GET `/delete-user/callback`                                                         | Completes an account deletion from its confirmation email. Requires a session and that user's stored token. Redirects to Account settings without deleting while the account is the only owner of an organization. Uses the default rate limit. |
| POST `/stripe/webhook`                                                              | Requires a valid Stripe webhook signature. Has no rate limit.                                                                                                                                                                                   |

The default rate limit is 100 requests per IP and path in 10 seconds; Better
Auth applies tighter built-in limits to sign-in, sign-up, and email senders. Limits run
before CAPTCHA verification, including on invalid and missing-token requests.
Counters live in the `rate_limit` Postgres table, so every Worker isolate
shares them. Turnstile is required for every public email sender.

`cf-connecting-ip` is the only configured client IP header. Cloudflare supplies
this header in deployed Workers; caller-supplied `x-forwarded-for` values cannot
select a different bucket. Direct local requests without the header use Better
Auth's development loopback fallback.

The remaining organization, billing, account, and session-management endpoints
require a session and their applicable authorization checks. In particular,
`/organization/invite-member` requires organization permission before sending an
invitation, and only owners invite owners and admins. `/delete-user` emails a
confirmation link and is refused while the account is the only owner of an
organization. Subscription changes require account ownership or an organization
owner/admin role. `/change-email` also requires Turnstile, which runs before the
session check.

## Session cache

`session.cookieCache` keeps a signed copy of the session and user in a cookie for
five minutes, so most requests do not read the session from Postgres. A session
that was revoked, or whose user was deleted, keeps working for up to five minutes
where only the cookie is checked. These always read the database:

- Project access and roles, on every request.
- WebSocket upgrades, through `requestPrincipal`. Reading the database there also
  sets no cookie, which would make TanStack Start rebuild the 101 response and fail
  the upgrade.
- `/organization/*`, `/subscription/*`, `/two-factor/*`, `/passkey/*`, and session
  revocation routes (`/revoke-session`, `/revoke-other-sessions`, `/revoke-sessions`),
  whose requests lose the cached cookie in `beforeAuth`.
- Better Auth's own account, email, and deletion endpoints.

## Disabled routes

`disabledPaths` keeps OAuth tokens on the server by disabling
`/get-access-token` and `/refresh-token`, and disables `/two-factor/send-otp` and
`/two-factor/verify-otp` because 2FA uses TOTP and backup codes rather than
same-channel email codes. `viewBackupCodes` is server-only and has no HTTP route.

## Turnstile configuration

`TURNSTILE_HOSTNAMES` is a comma-separated list of exact hostnames, without
schemes, ports, paths, or wildcards. Whitespace is trimmed and names are lowercased.
If the variable is absent, the hostname of `BETTER_AUTH_URL` is used. Empty or
malformed lists fail during auth configuration. Local development allows
`localhost`. The production value is configured under `env.production` in
`apps/web/wrangler.jsonc`.

Every token must report an allowed hostname and action `auth-email`. The auth
pages, account settings, and the server share the action constant in `roles.ts`.
Missing tokens, failed verification, missing/mismatched hostname or action,
duplicate/expired tokens, and provider outages fail before any email is sent.
Turnstile's Siteverify service enforces token expiry and single use.

Sign-up, resend, and reset requests return the same response body whether or not
an account exists; only the recipient's inbox differs. CAPTCHA failures and
rate-limit responses do not include account information. These are
response-body guarantees; local tests do not establish constant timing.

## Verification

From the repository root:

```sh
bun test apps/web/src/lib/auth.test.ts apps/web/src/lib/auth-abuse.test.ts
```

`auth-abuse.test.ts` uses the production auth options, Better Auth's HTTP
handler, a memory adapter, captured email delivery, and mocked external
Turnstile/Stripe boundaries. It checks valid/missing/invalid tokens, hostname
and action enforcement, provider failures, generic responses, rate limits,
path normalization, the verification and reset flows, and that sign-up never
reaches Stripe. No external provider requests are made.
