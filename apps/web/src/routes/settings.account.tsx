import { createFileRoute } from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";

const AccountPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (await import("#/routes/settings/account/-components/account-page"))
          .AccountPage,
);

// Why the emailed deletion link was refused, as `organization-policy.ts` names it.
const deletionBlocks = ["blocked", "subscribed", "unchecked"] as const;

export const Route = createFileRoute("/settings/account")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { deletion?: (typeof deletionBlocks)[number] } => ({
    deletion: deletionBlocks.find((reason) => reason === search.deletion),
  }),
  component: AccountPage,
});
