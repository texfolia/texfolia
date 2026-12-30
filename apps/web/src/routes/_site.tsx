import { createFileRoute, Outlet } from "@tanstack/react-router";

import { Footer } from "#components/site-footer.tsx";
import { Header } from "#components/site-header.tsx";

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
