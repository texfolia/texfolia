import {
  createFileRoute,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";
import { Checkbox } from "@texfolia/ui/components/checkbox";
import { type ReactNode, useEffect, useId, useState } from "react";

import { authClient } from "#/lib/auth/auth-client";
import { AuthMessages, AuthShell } from "#/lib/auth/auth-shell";
import { grantedScopes } from "#/lib/mcp/consent";
import { getConsentRequest } from "#/lib/mcp/consent.functions";

type ConsentLoaderData = NonNullable<ReturnType<typeof Route.useLoaderData>>;

function ConsentError({ error }: ErrorComponentProps) {
  return (
    <AuthShell
      title="This request can't continue"
      description={
        (error instanceof Error && error.message) ||
        "Start connecting again from your MCP client."
      }
    />
  );
}

function ConsentPage(): ReactNode {
  const request = Route.useLoaderData();
  useEffect(() => {
    // The login page keeps the signed request and resumes it after sign-in.
    if (request && !request.signedIn)
      window.location.assign(`/login${window.location.search}`);
  }, [request]);
  return request?.signedIn ? <ConsentForm request={request} /> : null;
}

function ConsentForm({
  request,
}: {
  request: Extract<ConsentLoaderData, { signedIn: true }>;
}) {
  const writeId = useId();
  const [allowWrite, setAllowWrite] = useState(true);
  const [pending, setPending] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const name = request.clientName ?? "An MCP client";

  async function answer(accept: boolean) {
    setPending(accept ? "allow" : "deny");
    setError(null);
    try {
      // The auth client follows the redirect back to the MCP client.
      const result = await authClient.oauth2.consent({
        accept,
        ...(accept && { scope: grantedScopes(request, allowWrite).join(" ") }),
      });
      if (result.error) {
        setError(
          result.error.message ??
            "This request could not be completed. Start connecting again.",
        );
        setPending(null);
      }
    } catch {
      setError(
        "We couldn't reach Texfolia. Check your connection and try again.",
      );
      setPending(null);
    }
  }

  return (
    <AuthShell
      title={`Connect ${name} to Texfolia?`}
      description={`Signed in as ${request.email}`}
    >
      <div className="flex flex-col gap-4 text-sm">
        <dl className="bg-muted/50 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md p-3">
          {request.metadataHost && (
            <>
              <dt className="text-muted-foreground">Published by</dt>
              <dd className="wrap-anywhere">{request.metadataHost}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Returns to</dt>
          <dd className="wrap-anywhere">{request.redirectTo ?? "Unknown"}</dd>
        </dl>
        <p className="text-muted-foreground">
          The name above is what the app calls itself. Only continue if you
          started connecting it yourself.
        </p>
        <ul className="flex flex-col gap-3">
          {request.read && (
            <li>
              <p className="font-medium">View your projects</p>
              <p className="text-muted-foreground">
                List the projects you can open and read their files, compile
                results, PDFs and comments.
              </p>
            </li>
          )}
          {request.write && (
            <li className="flex items-start gap-3">
              <Checkbox
                id={writeId}
                className="mt-0.5"
                checked={allowWrite}
                onCheckedChange={(checked) => setAllowWrite(checked === true)}
              />
              <label htmlFor={writeId}>
                <span className="block font-medium">Make changes</span>
                <span className="text-muted-foreground block">
                  Edit, create, rename and delete files, compile, and comment,
                  where your role on a project allows it. Compiles count toward
                  your plan.
                </span>
              </label>
            </li>
          )}
        </ul>
        <AuthMessages error={error} />
        <div className="flex flex-col gap-2">
          <Button disabled={pending !== null} onClick={() => answer(true)}>
            {pending === "allow" ? "Connecting…" : "Allow"}
          </Button>
          <Button
            variant="outline"
            disabled={pending !== null}
            onClick={() => answer(false)}
          >
            {pending === "deny" ? "Canceling…" : "Deny"}
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}

// Where Texfolia's OAuth server asks the user to let an MCP client act for
// them. The query is the signed authorization request; nothing else in it is
// read.
export const Route = createFileRoute("/oauth/consent")({
  ssr: false,
  // The raw query: the router re-encodes `location.searchStr`, which breaks
  // the signature. Without SSR the loader always runs in the browser.
  loader: () => getConsentRequest({ data: { query: window.location.search } }),
  head: () => ({ meta: [{ title: "Connect an app | Texfolia" }] }),
  component: ConsentPage,
  errorComponent: ConsentError,
});
