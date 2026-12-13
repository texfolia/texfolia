import { Check } from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, Show } from "solid-js";

import { authClient } from "#/lib/auth/client";
import { loadConsent } from "#/lib/auth/flows";
import { grantedScopes } from "#/features/mcp/consent";

export default function Consent() {
  useHead({ tag: "title", props: { children: "Connect an app | Texfolia" } });
  const location = useLocation();
  const consent = createMemo(() => loadConsent(location.search));
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");

  async function answer(accept: boolean, allowWrite = false) {
    const request = consent();
    if (!request || pending()) return;
    setPending(true);
    setError("");
    try {
      const result = await authClient.oauth2.consent({
        accept,
        ...(accept && { scope: grantedScopes(request, allowWrite).join(" ") }),
      });
      if (result.error)
        setError("Could not complete the request. Start connecting again.");
    } catch {
      setError("Could not connect. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main class="mx-auto max-w-lg px-6 py-12">
      <Show
        when={consent()}
        fallback={
          <h1 class="text-2xl font-semibold">
            Start connecting again from your MCP client.
          </h1>
        }
      >
        {(request) => (
          <>
            <h1 class="text-2xl font-semibold">
              Connect {request().clientName ?? "an MCP client"} to Texfolia?
            </h1>
            <p class="text-muted-foreground mt-3">
              Signed in as {request().email}. Continue if you started this
              request.
            </p>
            <dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <Show when={request().metadataHost}>
                {(host) => (
                  <>
                    <dt>Published by</dt>
                    <dd class="break-all">{host()}</dd>
                  </>
                )}
              </Show>
              <dt>Returns to</dt>
              <dd class="break-all">{request().redirectTo ?? "Unknown"}</dd>
            </dl>
            <Show when={request().read}>
              <p class="text-muted-foreground mt-4">
                The app can view projects you can open, including files, PDFs,
                and comments.
              </p>
            </Show>
            <form
              class="mt-5 grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void answer(
                  true,
                  new FormData(event.currentTarget).has("write"),
                );
              }}
            >
              <Show when={request().write}>
                <Field class="flex items-center gap-3">
                  <Checkbox
                    name="write"
                    class="border-control-strong grid size-6 place-items-center rounded border"
                    defaultChecked
                  >
                    <CheckboxIndicator aria-hidden="true">
                      <Check size={14} strokeWidth={1} />
                    </CheckboxIndicator>
                  </Checkbox>
                  <FieldLabel>
                    Allow edits, comments, and compilation
                  </FieldLabel>
                </Field>
              </Show>
              <div class="flex gap-3">
                <Button class="primary" type="submit" disabled={pending()}>
                  Allow
                </Button>
                <Button
                  class="secondary"
                  disabled={pending()}
                  onClick={() => answer(false)}
                >
                  Deny
                </Button>
              </div>
              <Show when={error()}>
                {(message) => <p role="alert">{message()}</p>}
              </Show>
            </form>
          </>
        )}
      </Show>
    </main>
  );
}
