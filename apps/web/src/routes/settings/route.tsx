import { createFileRoute, redirect } from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";

const SettingsLayout = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (await import("#/routes/settings/-components/settings-layout"))
          .SettingsLayout,
);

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
