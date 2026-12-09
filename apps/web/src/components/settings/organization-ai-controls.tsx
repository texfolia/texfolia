import { Link, useRouter } from "@tanstack/react-router";
import { Badge } from "@texfolia/ui/components/badge";
import { Button } from "@texfolia/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@texfolia/ui/components/card";
import { Checkbox } from "@texfolia/ui/components/checkbox";
import { Field, FieldLabel } from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@texfolia/ui/components/table";
import { useId, useState } from "react";

import {
  saveOrganizationAiChatTitles,
  saveOrganizationAiMember,
  saveOrganizationAiModels,
} from "#/lib/billing/billing.functions";
import type { OrganizationAiControls } from "#/lib/billing/usage-analytics";
import { organizationRoleLabels } from "#/lib/organizations/roles";

import { formatUsd, type UsageRunsSearch } from "./usage-format";

type Member = OrganizationAiControls["members"][number];

const failure = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

function capTone(percent: number) {
  if (percent >= 100) return "bg-destructive";
  return percent >= 80 ? "bg-warning" : "bg-primary";
}

function CapBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full ${capTone(percent)}`}
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </div>
  );
}

function MemberRow({
  organizationId,
  member,
  runsScope,
}: {
  organizationId: string;
  member: Member;
  runsScope: UsageRunsSearch;
}) {
  const router = useRouter();
  const id = useId();
  const initialCap =
    member.monthlyCapDollars === null ? "" : String(member.monthlyCapDollars);
  const [cap, setCap] = useState(initialCap);
  const [enabled, setEnabled] = useState(member.assistantEnabled);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const changed = cap !== initialCap || enabled !== member.assistantEnabled;
  const label = member.name || member.email;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await saveOrganizationAiMember({
        data: {
          organizationId,
          memberId: member.userId,
          assistantEnabled: enabled,
          monthlyCapDollars: cap.trim() === "" ? null : Number(cap),
        },
      });
      await router.invalidate();
    } catch (cause: unknown) {
      setError(failure(cause, "Could not save. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <TableRow>
      <TableCell>
        <Link
          to="/settings/usage/runs"
          search={{
            ...runsScope,
            provider: undefined,
            memberId: member.userId,
          }}
          className="font-medium underline-offset-4 hover:underline"
          aria-label={`View runs for ${label}`}
        >
          {label}
        </Link>
        {member.name && (
          <div className="text-muted-foreground text-xs">{member.email}</div>
        )}
      </TableCell>
      <TableCell className="text-muted-foreground text-xs">
        {organizationRoleLabels[member.role]}
      </TableCell>
      <TableCell className="min-w-36">
        <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
          <span>{formatUsd(member.monthSpentDollars, 2)}</span>
          <span className="text-muted-foreground">
            {member.capUsedPercent.toFixed(0)}%
            {member.monthlyCapDollars === null ? " of shared" : ""}
          </span>
        </div>
        <CapBar
          percent={member.capUsedPercent}
          label={`${label}'s spend against their cap`}
        />
      </TableCell>
      <TableCell colSpan={2}>
        <form
          className="flex flex-wrap items-center gap-3"
          onSubmit={(event) => void save(event)}
        >
          <Input
            id={`${id}-cap`}
            aria-label={`${label}'s monthly cap in US dollars`}
            className="h-8 w-28"
            type="number"
            min={0}
            max={10000}
            step="0.01"
            placeholder="No cap"
            value={cap}
            onChange={(event) => setCap(event.target.value)}
            disabled={pending}
          />
          <Field orientation="horizontal" className="w-auto">
            <Checkbox
              id={`${id}-enabled`}
              checked={enabled}
              onCheckedChange={(checked) => setEnabled(checked)}
              disabled={pending}
            />
            <FieldLabel htmlFor={`${id}-enabled`} className="text-xs">
              Assistant on
            </FieldLabel>
          </Field>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={pending || !changed}
          >
            {pending ? "Saving…" : "Save"}
          </Button>
          {error && (
            <p role="alert" className="text-destructive basis-full text-xs">
              {error}
            </p>
          )}
        </form>
      </TableCell>
    </TableRow>
  );
}

function AllowedModels({
  organizationId,
  controls,
}: {
  organizationId: string;
  controls: OrganizationAiControls;
}) {
  const router = useRouter();
  const id = useId();
  const [allowAll, setAllowAll] = useState(controls.allowedModels === null);
  const [selected, setSelected] = useState(
    () => new Set<string>(controls.allowedModels),
  );
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const models = controls.models;
  // Allowed models the catalog no longer offers still show, so they can be removed.
  const offered = models ?? [];
  const missing = (controls.allowedModels ?? []).filter(
    (model) => !offered.some((m) => m.id === model),
  );
  const options = [
    ...offered,
    ...missing.map((model) => ({ id: model, name: `${model} (unavailable)` })),
  ].filter(
    (model) =>
      !query ||
      `${model.name} ${model.id}`.toLowerCase().includes(query.toLowerCase()),
  );

  async function save() {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await saveOrganizationAiModels({
        data: {
          organizationId,
          models: allowAll
            ? null
            : [...selected].filter((model) =>
                offered.some((m) => m.id === model),
              ),
        },
      });
      setMessage("Model access saved.");
      await router.invalidate();
    } catch (cause: unknown) {
      setError(failure(cause, "Could not save model access. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <div>
        <h3 id={`${id}-title`} className="text-sm font-medium">
          Models
        </h3>
        <p className="text-muted-foreground text-xs">
          Which models members may use in the organization's projects.
        </p>
      </div>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-all`}
          checked={allowAll}
          onCheckedChange={(checked) => setAllowAll(checked)}
          disabled={pending}
        />
        <FieldLabel htmlFor={`${id}-all`}>
          Allow every model, including models added later
        </FieldLabel>
      </Field>
      {!allowAll &&
        (models === null ? (
          <p role="status" className="text-muted-foreground text-xs">
            The model list is unavailable right now. Try again later.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <Input
              aria-label="Search models"
              placeholder="Search models"
              className="h-8 max-w-xs"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="grid max-h-64 grid-cols-1 gap-x-4 gap-y-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
              {options.map((model) => (
                <Field key={model.id} orientation="horizontal">
                  <Checkbox
                    id={`${id}-${model.id}`}
                    checked={selected.has(model.id)}
                    onCheckedChange={(checked) =>
                      setSelected((current) => {
                        const next = new Set(current);
                        if (checked) next.add(model.id);
                        else next.delete(model.id);
                        return next;
                      })
                    }
                    disabled={pending}
                  />
                  <FieldLabel
                    htmlFor={`${id}-${model.id}`}
                    className="min-w-0 text-xs"
                  >
                    <span className="truncate" title={model.id}>
                      {model.name}
                    </span>
                  </FieldLabel>
                </Field>
              ))}
              {!options.length && (
                <p className="text-muted-foreground text-xs">
                  No models match.
                </p>
              )}
            </div>
            <p className="text-muted-foreground text-xs tabular-nums">
              {selected.size} {selected.size === 1 ? "model" : "models"} allowed
            </p>
          </div>
        ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          onClick={() => void save()}
          disabled={
            pending || (!allowAll && (models === null || selected.size === 0))
          }
        >
          {pending ? "Saving…" : "Save model access"}
        </Button>
        {error && (
          <p role="alert" className="text-destructive text-xs">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-muted-foreground text-xs">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}

function PrivateChatTitles({
  organizationId,
  visible,
}: {
  organizationId: string;
  visible: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [checked, setChecked] = useState(visible);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save(next: boolean) {
    setChecked(next);
    setPending(true);
    setError("");
    try {
      await saveOrganizationAiChatTitles({
        data: { organizationId, privateChatTitlesVisible: next },
      });
      await router.invalidate();
    } catch (cause: unknown) {
      setChecked(!next);
      setError(failure(cause, "Could not save chat privacy. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2">
      <div>
        <h3 id={`${id}-title`} className="text-sm font-medium">
          Chat privacy
        </h3>
        <p className="text-muted-foreground text-xs">
          Owners and admins always see the titles of shared chats. Private chats
          show as “Private chat” unless this is on. While it is on, members see
          a notice in their private chats.
        </p>
      </div>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-visible`}
          checked={checked}
          onCheckedChange={(next) => void save(next)}
          disabled={pending}
        />
        <FieldLabel htmlFor={`${id}-visible`}>
          Owners and admins can see the titles of members' private chats
        </FieldLabel>
      </Field>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * An organization's AI controls beside its usage: spend against the shared
 * cap this month, which models members may use, and each member's cap and
 * access, members closest to their cap first.
 */
export function OrganizationAiControlsCard({
  organizationId,
  controls,
  runsScope,
}: {
  organizationId: string;
  controls: OrganizationAiControls;
  runsScope: UsageRunsSearch;
}) {
  const sharedPercent =
    controls.monthlyCapDollars > 0
      ? (controls.monthSpentDollars / controls.monthlyCapDollars) * 100
      : controls.monthSpentDollars > 0
        ? 100
        : 0;
  const off = controls.members.filter((member) => !member.assistantEnabled);

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI controls</CardTitle>
        <CardDescription>
          Limits on the AI usage this organization pays for, in its own
          projects. Caps count this calendar month (UTC), whatever period the
          page shows, and apply on top of each member's own cap.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm tabular-nums">
            <span>
              <strong>{formatUsd(controls.monthSpentDollars, 2)}</strong> of{" "}
              {formatUsd(controls.monthlyCapDollars, 2)} shared cap this month
            </span>
            {off.length > 0 && (
              <Badge variant="secondary">
                Assistant off for {off.length}{" "}
                {off.length === 1 ? "member" : "members"}
              </Badge>
            )}
          </div>
          <CapBar
            percent={sharedPercent}
            label="Organization spend against its shared cap"
          />
        </section>

        <section className="flex flex-col gap-2" aria-label="Members">
          <div>
            <h3 className="text-sm font-medium">Members</h3>
            <p className="text-muted-foreground text-xs">
              Closest to their cap first. Leave a cap empty to bound a member
              only by the shared cap. Turning the assistant off stops their next
              request, even mid-reply.
            </p>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>This month</TableHead>
                <TableHead colSpan={2}>Monthly cap and access</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {controls.members.map((member) => (
                <MemberRow
                  key={`${member.userId}-${member.monthlyCapDollars}-${member.assistantEnabled}`}
                  organizationId={organizationId}
                  member={member}
                  runsScope={runsScope}
                />
              ))}
            </TableBody>
          </Table>
        </section>

        <AllowedModels
          key={(controls.allowedModels ?? ["*"]).join("\n")}
          organizationId={organizationId}
          controls={controls}
        />

        <PrivateChatTitles
          key={String(controls.privateChatTitlesVisible)}
          organizationId={organizationId}
          visible={controls.privateChatTitlesVisible}
        />
      </CardContent>
    </Card>
  );
}
