import { Form, useField, useForm } from "@formisch/react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";
import { Field, FieldLabel } from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";
import { useId, useState } from "react";
import * as v from "valibot";

import { projectNameSchema } from "#/lib/projects/project.schema";
import { useProjects } from "#/routes/projects/-components/projects-provider";

const projectFormSchema = v.object({ name: projectNameSchema });

export function ProjectForm({
  onPendingChange,
}: {
  onPendingChange: (pending: boolean) => void;
}) {
  const navigate = useNavigate();
  const projects = useProjects();
  const nameId = useId();
  const form = useForm({
    schema: projectFormSchema,
    initialInput: { name: "" },
  });
  const name = useField(form, { path: ["name"] });
  const [error, setError] = useState("");
  const pending = form.isSubmitting;
  const message = name.errors?.[0] ?? error;
  return (
    <Form
      of={form}
      className="flex flex-col gap-4"
      onSubmit={async (output) => {
        setError("");
        onPendingChange(true);
        try {
          const id = await projects.create(output.name);
          await navigate({
            to: "/project/$projectId",
            params: { projectId: id },
          });
        } catch {
          setError(
            "Unable to create your project. Try again or choose a different name.",
          );
        } finally {
          onPendingChange(false);
        }
      }}
    >
      <Field>
        <FieldLabel htmlFor={nameId}>Project name</FieldLabel>
        <Input
          {...name.props}
          id={nameId}
          value={name.input ?? ""}
          placeholder="My project"
          required
          disabled={pending}
        />
      </Field>
      {message && (
        <p role="alert" className="text-destructive text-sm">
          {message}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create project"}
      </Button>
    </Form>
  );
}
