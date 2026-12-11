import { Link } from "@tanstack/react-router";
import { useState } from "react";
import * as v from "valibot";

import { ConfirmDialog, type Confirmation } from "#/components/confirm-dialog";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Item, ItemContent, ItemTitle } from "#/components/ui/item";
import {
  NativeSelect,
  NativeSelectOption,
} from "#/components/ui/native-select";
import { Textarea } from "#/components/ui/textarea";
import type { OrganizationState } from "#/hooks/use-organization";
import {
  templateDraftSchema,
  type TemplateVisibility,
  templateLicenses,
} from "#/lib/templates/hosted";
import {
  createTemplateDraft,
  setTemplateVisibility,
} from "#/lib/templates/hosted.functions";

export function OrganizationTemplates({ org }: { org: OrganizationState }) {
  const { organization, pending, refresh, run } = org;
  const { templates } = organization;
  const [showDraft, setShowDraft] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  if (!templates) return null;

  function changeVisibility(
    action: TemplateVisibility["action"],
    templateId: string,
  ) {
    const target = { templateId, organizationId: organization.id };
    void run(async () => {
      await setTemplateVisibility({
        data:
          action === "publish"
            ? { ...target, action, confirmedRights: true }
            : { ...target, action },
      });
      await refresh();
      switch (action) {
        case "publish":
          return "Template published.";
        case "unpublish":
          return "Template returned to drafts.";
        case "discard":
          return "Draft discarded.";
      }
    });
  }

  return (
    <Item variant="outline">
      <ItemContent className="gap-4">
        <ItemTitle>Templates</ItemTitle>
        {templates.templates.length > 0 && (
          <ul className="flex flex-col gap-4">
            {templates.templates.map((template) => (
              <li
                key={template.id}
                className="flex flex-col gap-3 border-t pt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{template.title}</p>
                    <p className="text-muted-foreground text-sm">
                      {template.state === "published"
                        ? "Published"
                        : "Private draft"}
                    </p>
                  </div>
                  {template.state === "published" && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        render={
                          <Link
                            to="/templates/$orgSlug/$titleSlug"
                            params={{
                              orgSlug: templates.orgSlug,
                              titleSlug: template.titleSlug,
                            }}
                          />
                        }
                      >
                        Open template
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={pending}
                        onClick={() =>
                          changeVisibility("unpublish", template.id)
                        }
                      >
                        Unpublish
                      </Button>
                    </div>
                  )}
                </div>
                {template.state === "draft" && (
                  <form
                    className="flex flex-col gap-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (
                        new FormData(event.currentTarget).get("rights") === null
                      )
                        return;
                      changeVisibility("publish", template.id);
                    }}
                  >
                    <Field orientation="horizontal">
                      <Checkbox
                        id={`template-rights-${template.id}`}
                        name="rights"
                        required
                        disabled={pending}
                      />
                      <FieldLabel
                        htmlFor={`template-rights-${template.id}`}
                        className="font-normal"
                      >
                        I reviewed the saved files and can share them under{" "}
                        {template.license}.
                      </FieldLabel>
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" disabled={pending}>
                        Publish
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => {
                          setConfirmation({
                            title: `Discard ${template.title}?`,
                            description:
                              "This deletes the draft and its copy of the saved files.",
                            action: "Discard draft",
                            onConfirm: () =>
                              changeVisibility("discard", template.id),
                          });
                        }}
                      >
                        Discard draft
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {templates.projects.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Add a project to this organization to create a template.
          </p>
        ) : showDraft ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              void run(async () => {
                const data = v.parse(templateDraftSchema, {
                  organizationId: organization.id,
                  projectId: values.get("project"),
                  title: values.get("title"),
                  description: values.get("description"),
                  license: values.get("license"),
                });
                await createTemplateDraft({ data });
                setShowDraft(false);
                await refresh();
                return "Draft saved.";
              });
            }}
          >
            <p className="text-muted-foreground text-sm">
              A draft copies the project's saved files. Publishing lets anyone
              with the link create a project from that copy.
            </p>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="template-project">
                  Source project
                </FieldLabel>
                <NativeSelect id="template-project" name="project" required>
                  {templates.projects.map(({ id, name }) => (
                    <NativeSelectOption key={id} value={id}>
                      {name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="template-title">Title</FieldLabel>
                <Input
                  id="template-title"
                  name="title"
                  maxLength={80}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="template-description">
                  Description
                </FieldLabel>
                <Textarea
                  id="template-description"
                  name="description"
                  maxLength={1000}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="template-license">License</FieldLabel>
                <NativeSelect
                  id="template-license"
                  name="license"
                  required
                  defaultValue=""
                >
                  <NativeSelectOption value="" disabled>
                    Select a license
                  </NativeSelectOption>
                  {templateLicenses.map((license) => (
                    <NativeSelectOption key={license} value={license}>
                      {license}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </FieldGroup>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending}>
                Save draft
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => setShowDraft(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button
            variant="outline"
            className="self-start"
            disabled={pending}
            onClick={() => setShowDraft(true)}
          >
            New template
          </Button>
        )}
        <ConfirmDialog
          confirmation={confirmation}
          onClose={() => setConfirmation(null)}
        />
      </ItemContent>
    </Item>
  );
}
