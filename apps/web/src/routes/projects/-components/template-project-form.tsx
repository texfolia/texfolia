import { useNavigate } from "@tanstack/react-router";
import { starterCatalog } from "@texfolia/templates/catalog";
import { Button } from "@texfolia/ui/components/button";
import { Field, FieldLabel } from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";
import { cn } from "cn";
import { useId, useState } from "react";
import * as v from "valibot";

import { PlanLimitNotice } from "#/components/plan-limit-notice";
import { createProjectFromTemplate } from "#/lib/projects/project.functions";
import { projectNameSchema } from "#/lib/projects/project.schema";

export function TemplateProjectForm({
  initialTemplateId,
  onPendingChange,
}: {
  /** The starter to select first, such as one picked on /templates. */
  initialTemplateId?: string;
  onPendingChange: (pending: boolean) => void;
}) {
  const navigate = useNavigate();
  const id = useId();
  const [templateId, setTemplateId] = useState(
    () =>
      starterCatalog.find((starter) => starter.id === initialTemplateId)?.id ??
      starterCatalog[0]?.id ??
      "",
  );
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        const parsed = v.safeParse(projectNameSchema, name);
        if (!parsed.success) {
          setError(parsed.issues[0].message);
          return;
        }
        setPending(true);
        onPendingChange(true);
        setError("");
        try {
          const created = await createProjectFromTemplate({
            data: { name: parsed.output, templateId },
          });
          await navigate({
            to: "/project/$projectId",
            params: { projectId: created.id },
          });
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "Unable to create your project. Please try again.",
          );
        } finally {
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <fieldset className="grid grid-cols-2 gap-3" disabled={pending}>
        <legend className="sr-only">Template</legend>
        {starterCatalog.map((starter) => {
          const checked = starter.id === templateId;
          return (
            <label
              key={starter.id}
              className={cn(
                "has-focus-visible:ring-ring flex cursor-pointer flex-col gap-2 rounded-xl border p-3 transition-colors has-focus-visible:ring-2",
                checked ? "border-foreground bg-accent" : "hover:bg-accent",
              )}
            >
              <input
                type="radio"
                name="template"
                value={starter.id}
                checked={checked}
                onChange={() => setTemplateId(starter.id)}
                className="sr-only"
              />
              <span className="aspect-[4/3] overflow-hidden rounded-md border bg-white">
                <img
                  src={starter.preview}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover object-top"
                />
              </span>
              <span className="text-sm font-medium">{starter.title}</span>
              <span className="text-muted-foreground text-xs leading-relaxed">
                {starter.description}
              </span>
            </label>
          );
        })}
      </fieldset>
      <Field>
        <FieldLabel htmlFor={id}>Project name</FieldLabel>
        <Input
          id={id}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="My project"
          required
          disabled={pending}
        />
      </Field>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          <PlanLimitNotice message={error} />
        </p>
      )}
      <Button type="submit" disabled={pending || !templateId}>
        {pending ? "Creating…" : "Create project"}
      </Button>
    </form>
  );
}
