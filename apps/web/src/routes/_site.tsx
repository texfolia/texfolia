import { createFileRoute, Outlet } from "@tanstack/react-router";

import { Footer } from "#lib/components/footer.tsx";
import { Header } from "#lib/components/header.tsx";

export const Route = createFileRoute("/_site")({
  component: () => (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  ),
});
