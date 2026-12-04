# Billing

Stripe billing for the product app: subscription plans, checkout, the customer
portal and webhooks (through the Better Auth Stripe plugin), plan entitlements,
and AI usage metering. See [Configure subscription billing](../../../../../docs/features/billing.md)
and [AI metering](../../../../../docs/features/ai-assistant.md#check-metering).

| Module                                              | Contents                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usage.ts`, `usage-analytics.ts`, `format-bytes.ts` | Client-safe. `nanoDollars`, `markedUpNanos`, `usagePeriods`, `UsageDashboard`, `UsagePeriod`, and `BillingError` (a refusal with an HTTP status). Public plans (`paidPlans`) live in `@texfolia/contracts/plans`                                                                                                                                                                                     |
| `stripe.ts`                                         | Checkout, portal and webhooks: `createBillingPlugin` (which maps the price IDs to Better Auth plans), `authorizeOrganizationBilling`, `enforceBillingScope`, `isStripeAutomaticTaxEnabled`, `stripeTaxCodes`, `allowedAiTaxCodes`, `validatePlanPrice`, `validateAiPrice`, `isValidAiMeter`, `aiMeterSettings`, `getStripeClient`. Loads the Stripe SDK                                              |
| `entitlements.ts`, `subscription-status.ts`         | `compilePlan`, `aiEntitlement` (`past_due` keeps access)                                                                                                                                                                                                                                                                                                                                             |
| `seats.ts`                                          | `reconcileTeamSeats` (hourly repair of Team seat drift)                                                                                                                                                                                                                                                                                                                                              |
| `overview.ts`, `usage-analytics.server.ts`          | Settings pages: `billingOverview`, `paymentIssues` (the failed-payment banner), `saveOrganizationAiCap`, `getUsageDashboard`, `fetchStripeInvoices`, `fetchStripeMeterSummary`                                                                                                                                                                                                                       |
| `metering.ts`                                       | AI metering: `getAiSettings` (per-user spend cap), `getOrganizationAiSettings` (shared organization cap), `aiSpend`, `payerAiSpend`, `reserveAiRequest`, `ensureAiSubscription` (attaches the metered price, once per subscription), `forgetAiSubscription`, `reconcileAiUsage` (prices requests and reports Stripe meter events), and the `MeteringConfig`, `RequestCost` and `MeterReporter` types |

Load the server modules only on the server.

## Boundaries

The feature depends on `@texfolia/db` (subscriptions, members, AI usage tables),
`@texfolia/contracts` (public plans), and `#/lib/roles`. It does not
depend on storage, compile or projects.

- **Checkout, portal and webhooks** are the Better Auth Stripe plugin's
  endpoints (`/api/auth/subscription/*`, `/api/auth/stripe/webhook`). The
  plugin, its plan scope check and organization authorization live in
  `stripe.ts`; `createAuth` in `#/lib/auth` installs them. Plan data
  (`paidPlans`) lives in `@texfolia/contracts/plans`, because `apps/web` shows
  the same prices.
- **AI usage metering** lives here, not in the assistant. The assistant asks
  for an entitlement, reserves each request against the user's cap and, when an
  organization pays, its shared cap, and reconciles after the run. The cost source is injected: `reconcileAiUsage`
  takes a `RequestCost` callback, which the app binds to the AI Gateway logs
  API (`gatewayRequestCost` in `#/lib/ai/gateway.server`). Tests
  pass `report` to capture meter events instead of calling Stripe.

`billing.functions.ts` holds the `/settings/billing` server functions. TanStack
Router owns the settings route. The auth route receives Stripe webhooks.
`apps/web` `/pricing` reads only `paidPlans` from
`@texfolia/contracts/plans`.

## Checks

```sh
bun test apps/web/src/lib/billing
```

The database and Stripe paths are covered by the app's integration scripts:
`bun run --cwd apps/web test:ai-billing` (needs `INTEGRATION_DATABASE_URL`) and
`test:billing` (also needs a Stripe sandbox key and prices).
