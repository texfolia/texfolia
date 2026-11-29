import { createFileRoute, redirect } from "@tanstack/react-router";

import { SettingsLayout } from "#/routes/settings/-components/settings-layout";

export const Route = createFileRoute("/settings")({
  ssr: false,
  beforeLoad: ({ context, location }) => {
    if (!context.appUser)
      throw redirect({ to: "/login", search: { redirectTo: location.href } });
    return { user: context.appUser };
  },
  head: () => ({ meta: [{ title: "Settings | Texfolia" }] }),
  component: SettingsLayout,
});
