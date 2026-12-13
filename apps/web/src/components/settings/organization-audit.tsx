import { Button } from "@ui-sdk/solid/button";
import { createSignal, For, Show } from "solid-js";

import { SelectField } from "#/components/select-field";
import { UsageTable } from "#/components/settings/usage-table";
import {
  organizationAuditCategories,
  organizationAuditCategoryLabels,
  type OrganizationAuditCategory,
  type OrganizationAuditEventRecord,
} from "#/lib/audit/audit";
import { readOrganizationAudit } from "#/lib/settings/organizations";

export function OrganizationAudit(props: { organizationId: string }) {
  const [category, setCategory] =
    createSignal<OrganizationAuditCategory>("all");
  const [events, setEvents] = createSignal<OrganizationAuditEventRecord[]>();
  const [cursor, setCursor] = createSignal<{ id: string; createdAt: string }>();
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const categories = organizationAuditCategories.map((value) => ({
    value,
    label: organizationAuditCategoryLabels[value],
  }));

  async function load(requested: OrganizationAuditCategory, append = false) {
    if (pending()) return;
    setPending(true);
    setError("");
    try {
      const nextCursor = append ? cursor() : undefined;
      const page = await readOrganizationAudit({
        organizationId: props.organizationId,
        category: requested,
        ...(nextCursor ? { cursor: nextCursor } : {}),
      });
      setCategory(requested);
      setCursor(page.nextCursor ?? undefined);
      setEvents((current) =>
        append ? [...(current ?? []), ...page.events] : page.events,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not read the audit log.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section class="border-border grid gap-3 border-t pt-4">
      <h2 class="text-lg font-semibold">Audit log</h2>
      <form
        class="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const name = new FormData(event.currentTarget).get("category");
          const next =
            organizationAuditCategories.find((entry) => entry === name) ??
            "all";
          void load(next);
        }}
      >
        <SelectField
          name="category"
          label="Event category"
          choices={categories}
          initial="all"
        />
        <Button class="secondary" type="submit" disabled={pending()}>
          Load events
        </Button>
      </form>
      <Show when={events()}>
        {(rows) => (
          <UsageTable
            title="Events"
            columns={["Time (UTC)", "Actor", "Action"]}
            rows={rows().map((event) => [
              new Date(event.createdAt)
                .toISOString()
                .slice(0, 16)
                .replace("T", " "),
              event.actor?.name ?? "System",
              <details>
                <summary>{event.action}</summary>
                <dl>
                  <For each={Object.entries(event.metadata)}>
                    {([name, value]) => (
                      <div>
                        <dt class="font-medium">{name}</dt>
                        <dd class="break-all">
                          {typeof value === "object"
                            ? JSON.stringify(value)
                            : String(value)}
                        </dd>
                      </div>
                    )}
                  </For>
                </dl>
              </details>,
            ])}
            empty="No matching events."
          />
        )}
      </Show>
      <Show when={cursor()}>
        <Button
          class="secondary justify-self-start"
          disabled={pending()}
          onClick={() => load(category(), true)}
        >
          Load more
        </Button>
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </section>
  );
}
