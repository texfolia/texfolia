import { Button } from "@ui-sdk/solid/button";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Textarea } from "@ui-sdk/solid/textarea";
import { For, Show } from "solid-js";

import { SelectField } from "#/components/select-field";
import type { OrganizationActions } from "#/features/settings/organization-fields";
import {
  createOrganizationTemplate,
  setOrganizationTemplateVisibility,
  type Organization,
} from "#/features/settings/organizations";
import { templateLicenses } from "#/features/templates/hosted";

const licenses = templateLicenses.map((value) => ({ value, label: value }));

export function OrganizationTemplates(props: {
  organizationId: string;
  templates: NonNullable<Organization["templates"]>;
  actions: OrganizationActions;
}) {
  return (
    <section class="border-border grid gap-3 border-t pt-4">
      <h2 class="text-lg font-semibold">Published templates</h2>
      <ul class="divide-divider divide-y">
        <For
          each={props.templates.templates}
          fallback={<li>No template snapshots.</li>}
        >
          {(template) => (
            <li class="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p>{template.title}</p>
                <p class="text-sm">
                  {template.state} · {template.license}
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <Show
                  when={template.state === "published"}
                  fallback={
                    <>
                      <Button
                        class="secondary"
                        disabled={props.actions.pending}
                        onClick={() =>
                          props.actions.confirm({
                            title: `Publish ${template.title}?`,
                            description: `Publishing makes a copy of the template sources public under ${template.license}. Confirm that you have the rights to share every file under that license.`,
                            label: "Confirm rights and publish",
                            action: () =>
                              setOrganizationTemplateVisibility({
                                organizationId: props.organizationId,
                                templateId: template.id,
                                action: "publish",
                                confirmedRights: true,
                              }),
                          })
                        }
                      >
                        Publish
                      </Button>
                      <Button
                        class="secondary"
                        disabled={props.actions.pending}
                        onClick={() =>
                          props.actions.confirm({
                            title: `Discard ${template.title}?`,
                            description:
                              "The template snapshot will be deleted. Its source project stays in your organization.",
                            label: "Discard snapshot",
                            action: () =>
                              setOrganizationTemplateVisibility({
                                organizationId: props.organizationId,
                                templateId: template.id,
                                action: "discard",
                              }),
                          })
                        }
                      >
                        Discard snapshot
                      </Button>
                    </>
                  }
                >
                  <a
                    class="underline"
                    href={`/templates/${encodeURIComponent(props.templates.orgSlug)}/${encodeURIComponent(template.titleSlug)}`}
                  >
                    View template
                  </a>
                  <Button
                    class="secondary"
                    disabled={props.actions.pending}
                    onClick={() =>
                      props.actions.confirm({
                        title: `Unpublish ${template.title}?`,
                        description:
                          "Visitors lose access to the public template page. Projects already created from the template remain available.",
                        label: "Unpublish",
                        action: () =>
                          setOrganizationTemplateVisibility({
                            organizationId: props.organizationId,
                            templateId: template.id,
                            action: "unpublish",
                          }),
                      })
                    }
                  >
                    Unpublish
                  </Button>
                </Show>
              </div>
            </li>
          )}
        </For>
      </ul>
      <Show
        when={props.templates.projects.length > 0}
        fallback={
          <p class="text-sm">
            Create an organization project to save a template snapshot.
          </p>
        }
      >
        <form
          class="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const projectId = String(data.get("project") ?? "");
            const license = templateLicenses.find(
              (value) => value === data.get("license"),
            );
            if (!projectId || !license) return;
            void props.actions.run(async () => {
              await createOrganizationTemplate({
                organizationId: props.organizationId,
                projectId,
                license,
                title: String(data.get("title") ?? ""),
                description: String(data.get("description") ?? ""),
              });
              form.reset();
            });
          }}
        >
          <SelectField
            name="project"
            label="Source project"
            choices={props.templates.projects.map((project) => ({
              value: project.id,
              label: project.name,
            }))}
          />
          <Field class="grid gap-1">
            <FieldLabel>Template title</FieldLabel>
            <Input class="input" name="title" maxlength={80} required />
          </Field>
          <Field class="grid gap-1">
            <FieldLabel>Description</FieldLabel>
            <Textarea class="input" name="description" maxlength={1000} />
          </Field>
          <SelectField
            name="license"
            label="License"
            choices={licenses}
            initial="CC-BY-4.0"
          />
          <Button
            class="primary justify-self-start"
            type="submit"
            disabled={props.actions.pending}
          >
            Create draft snapshot
          </Button>
        </form>
      </Show>
    </section>
  );
}
