import { createFileRoute, redirect } from "@tanstack/react-router";

import { getOrganizationInvitation } from "#/lib/organizations/organization.functions";
import {
  InvitationError,
  InvitationPage,
} from "#/routes/accept-invitation/$invitationId/-components/invitation-page";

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
