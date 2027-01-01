import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_site/terms")({
  head: () => ({ meta: [{ title: "Terms of Service | Texfolia" }] }),
  component: () => (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-14 text-sm leading-relaxed">
      <h1>Terms of Service</h1>
      <p>
        By using Texfolia, you agree to use the service lawfully and respect
        resource limits on compilation, storage, and API usage.
      </p>
      <h2>Ownership</h2>
      <p>
        You retain full ownership of all LaTeX manuscripts, figures, and
        compiled PDFs you create on Texfolia.
      </p>
      <h2>Payment</h2>
      <p>
        Paid plans are billed in advance, each month or each year, and renew
        until you cancel them. You can cancel at any time in Settings → Billing.
        Cancelled plans are not refunded, and you keep access until the month or
        year that you paid for ends. If a renewal payment fails, the limits of
        the Free plan apply until it is paid.
      </p>
      <p>
        A seat added to a Team plan is charged right away for the rest of the
        period. On an annual plan, a seat that someone leaves is not credited.
        It stays yours, and someone else can take it, until the plan renews.
      </p>
      <h2>Availability</h2>
      <p>
        We aim for high availability across our edge and compilation
        infrastructure, and provide export tools so your source files always
        remain portable.
      </p>
    </div>
  ),
});
