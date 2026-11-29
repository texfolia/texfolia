import { createFileRoute, redirect } from "@tanstack/react-router";

import { InvitationError, InvitationPage } from "#/components/invitation-page";
import { getOrganizationInvitation } from "#/lib/organization.functions";

export const Route = createFileRoute("/accept-invitation/$invitationId")({
  ssr: false,
  beforeLoad: ({ location, context }) => {
    if (!context.appUser) {
      throw redirect({
        to: "/login",
        search: { redirectTo: location.pathname },
      });
    }
  },
  loader: ({ params }) =>
    getOrganizationInvitation({
      data: { invitationId: params.invitationId },
    }),
  head: () => ({ meta: [{ title: "Project invitation | Texfolia" }] }),
  component: InvitationPage,
  errorComponent: InvitationError,
});
