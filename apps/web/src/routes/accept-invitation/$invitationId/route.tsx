import {
  createFileRoute,
  type ErrorComponentProps,
  redirect,
} from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";
import { getOrganizationInvitation } from "#/lib/organizations/organization.functions";

const InvitationPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (
          await import("#/routes/accept-invitation/$invitationId/-components/invitation-page")
        ).InvitationPage,
);

const InvitationError = clientLazy<ErrorComponentProps>(
  import.meta.env.SSR
    ? null
    : async () =>
        (
          await import("#/routes/accept-invitation/$invitationId/-components/invitation-page")
        ).InvitationError,
);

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
