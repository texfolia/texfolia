<script lang="ts">
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";

  import { authClient } from "#lib/auth-client.ts";
  import Button from "#lib/components/ui/button.svelte";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let name = $state("");
  let slug = $state("");
  let inviteEmail = $state("");
  let inviteRole = $state<"member" | "admin">("member");
  let inviteOrgId = $state("");
  let busy = $state(false);
  let message = $state("");

  async function inviteMember(event: SubmitEvent, orgId: string) {
    event.preventDefault();
    if (!inviteEmail.trim() || busy) return;
    busy = true;
    message = "";
    const res = await authClient.organization.inviteMember({
      organizationId: orgId,
      email: inviteEmail.trim(),
      role: inviteRole,
    });
    busy = false;
    if (res.error) {
      message = res.error.message || "Could not send invitation.";
      return;
    }
    inviteEmail = "";
    inviteOrgId = "";
    window.location.reload();
  }

  async function createOrg(event: SubmitEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    busy = true;
    message = "";
    const resolvedSlug = (
      slug.trim() ||
      name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
    ).replace(/^-|-$/g, "");
    const res = await authClient.organization.create({
      name: name.trim(),
      slug: resolvedSlug,
    });
    busy = false;
    if (res.error) {
      message = res.error.message || "Could not create organization.";
      return;
    }
    const createdId = res.data?.id;
    if (createdId) {
      window.location.assign(
        `/settings/billing?organizationId=${encodeURIComponent(createdId)}`,
      );
      return;
    }
    window.location.reload();
  }
</script>

<svelte:head><title>Organizations | Texfolia</title></svelte:head>

<div class="max-w-2xl space-y-6">
  <div class="flex items-center justify-between gap-3">
    <div>
      <h1 class="text-lg font-semibold">Organizations</h1>
      <p class="text-muted-foreground text-xs">
        Share LaTeX projects, teams, and seats with your lab or group.
      </p>
    </div>
    <a
      href="#create-organization"
      class="border-border hover:bg-hover rounded border px-3 py-1.5 text-xs font-medium"
    >
      New organization
    </a>
  </div>

  {#if form?.error}
    <p role="alert" class="text-destructive text-xs">{form.error}</p>
  {/if}

  <form
    id="create-organization"
    onsubmit={createOrg}
    class="border-border space-y-3 rounded-lg border p-4"
  >
    <h2 class="text-sm font-medium">Create organization</h2>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field>
        <FieldLabel>Organization name</FieldLabel>
        <Input bind:value={name} placeholder="Applied Math Lab" required />
      </Field>
      <Field>
        <FieldLabel>Slug</FieldLabel>
        <Input bind:value={slug} placeholder="applied-math-lab" />
      </Field>
    </div>
    {#if message}
      <p class="text-destructive text-xs">{message}</p>
    {/if}
    <Button type="submit" variant="default" disabled={busy}>
      {busy ? "Creating..." : "Create organization"}
    </Button>
  </form>

  <div class="space-y-4">
    <h2 class="text-sm font-medium">Your organizations</h2>
    {#if data.organizations.length === 0}
      <p class="text-muted-foreground text-xs">
        You are not a member of any organization yet.
      </p>
    {:else}
      {#each data.organizations as org (org.id)}
        <section class="border-border space-y-4 rounded-lg border p-4 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-foreground text-sm font-semibold">{org.name}</h3>
              <p class="text-muted-foreground">/{org.slug}</p>
            </div>
            <div class="flex items-center gap-2">
              <span
                class="bg-chrome-panel text-muted-foreground rounded px-2 py-0.5 capitalize"
              >
                {org.role}
              </span>
              {#if org.role === "owner" || org.role === "admin"}
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onclick={() =>
                    (inviteOrgId = inviteOrgId === org.id ? "" : org.id)}
                >
                  Invite member
                </Button>
              {/if}
              <form method="POST" action="?/leaveOrg">
                <input type="hidden" name="organizationId" value={org.id} />
                <Button type="submit" variant="ghost" size="sm">Leave</Button>
              </form>
            </div>
          </div>

          {#if inviteOrgId === org.id}
            <form
              onsubmit={(e) => inviteMember(e, org.id)}
              class="flex flex-wrap gap-2"
            >
              <Input
                type="email"
                bind:value={inviteEmail}
                placeholder="teammate@university.edu"
                required
                class="min-w-44 flex-1"
              />
              <select
                bind:value={inviteRole}
                aria-label="Invitation role"
                class="border-border bg-background rounded-md border px-2 py-1 text-xs"
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
              <Button type="submit" variant="default" size="sm" disabled={busy}>
                Send invite
              </Button>
            </form>
          {/if}

          <div class="space-y-2">
            <h4 class="text-muted-foreground font-medium">
              Members ({org.members.length})
            </h4>
            <ul class="divide-border border-border divide-y rounded-md border">
              {#each org.members as m (m.id)}
                <li
                  class="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div>
                    <p class="text-foreground font-medium">
                      {m.name || m.email}
                    </p>
                    <p class="text-muted-foreground text-[11px]">{m.email}</p>
                  </div>
                  <div class="flex items-center gap-2">
                    {#if (org.role === "owner" || org.role === "admin") && m.userId !== data.currentUserId}
                      <form
                        method="POST"
                        action="?/changeRole"
                        class="flex items-center gap-1"
                      >
                        <input
                          type="hidden"
                          name="organizationId"
                          value={org.id}
                        />
                        <input type="hidden" name="memberId" value={m.id} />
                        <select
                          name="role"
                          value={m.role}
                          aria-label={`Role for ${m.email}`}
                          class="border-border bg-background rounded border px-1.5 py-0.5 text-xs"
                        >
                          <option value="member">Member</option>
                          <option value="admin">Admin</option>
                          {#if org.role === "owner"}
                            <option value="owner">Owner</option>
                          {/if}
                        </select>
                        <Button type="submit" variant="outline" size="xs">
                          Update
                        </Button>
                      </form>
                      <form method="POST" action="?/removeMember">
                        <input
                          type="hidden"
                          name="organizationId"
                          value={org.id}
                        />
                        <input type="hidden" name="memberId" value={m.id} />
                        <Button type="submit" variant="destructive" size="xs">
                          Remove
                        </Button>
                      </form>
                    {:else}
                      <span
                        class="bg-chrome-panel text-muted-foreground rounded px-2 py-0.5 capitalize"
                      >
                        {m.role}
                      </span>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          </div>

          {#if org.invitations.length > 0}
            <div class="space-y-2">
              <h4 class="text-muted-foreground font-medium">
                Pending invitations ({org.invitations.length})
              </h4>
              <ul
                class="divide-border border-border divide-y rounded-md border"
              >
                {#each org.invitations as inv (inv.id)}
                  <li class="flex items-center justify-between gap-2 px-3 py-2">
                    <span>{inv.email} ({inv.role ?? "member"})</span>
                    {#if org.role === "owner" || org.role === "admin"}
                      <form method="POST" action="?/revokeInvitation">
                        <input
                          type="hidden"
                          name="organizationId"
                          value={org.id}
                        />
                        <input
                          type="hidden"
                          name="invitationId"
                          value={inv.id}
                        />
                        <Button type="submit" variant="destructive" size="xs">
                          Revoke
                        </Button>
                      </form>
                    {/if}
                  </li>
                {/each}
              </ul>
            </div>
          {/if}

          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <h4 class="text-muted-foreground font-medium">
                Teams ({org.teams.length})
              </h4>
            </div>
            {#if org.role === "owner" || org.role === "admin"}
              <form
                method="POST"
                action="?/createTeam"
                class="flex items-center gap-2"
              >
                <input type="hidden" name="organizationId" value={org.id} />
                <Input
                  name="name"
                  aria-label="Team name"
                  placeholder="New team name"
                  required
                  class="flex-1"
                />
                <Button type="submit" variant="outline" size="sm">
                  Create team
                </Button>
              </form>
            {/if}
            {#if org.teams.length > 0}
              <ul
                class="divide-border border-border divide-y rounded-md border"
              >
                {#each org.teams as t (t.id)}
                  <li class="space-y-2 px-3 py-2">
                    <div class="flex items-center justify-between gap-2">
                      <h5 class="font-medium">{t.name}</h5>
                      {#if org.role === "owner" || org.role === "admin"}
                        <form method="POST" action="?/deleteTeam">
                          <input
                            type="hidden"
                            name="organizationId"
                            value={org.id}
                          />
                          <input type="hidden" name="teamId" value={t.id} />
                          <Button type="submit" variant="destructive" size="xs">
                            Delete team
                          </Button>
                        </form>
                      {/if}
                    </div>
                    {#if (org.role === "owner" || org.role === "admin") && org.members.length > 0}
                      <form
                        method="POST"
                        action="?/addTeamMember"
                        class="flex items-center gap-2"
                      >
                        <input
                          type="hidden"
                          name="organizationId"
                          value={org.id}
                        />
                        <input type="hidden" name="teamId" value={t.id} />
                        <select
                          name="userId"
                          aria-label={`Add member to ${t.name}`}
                          class="border-border bg-background rounded border px-1.5 py-0.5 text-xs"
                        >
                          {#each org.members as m (m.userId)}
                            <option value={m.userId}>{m.email}</option>
                          {/each}
                        </select>
                        <Button type="submit" variant="outline" size="xs">
                          Add to team
                        </Button>
                      </form>
                    {/if}
                    {#if t.members.length > 0}
                      <div class="flex flex-wrap gap-1.5">
                        {#each t.members as tm (tm.id)}
                          <form
                            method="POST"
                            action="?/removeTeamMember"
                            class="bg-chrome-panel inline-flex items-center gap-1 rounded px-2 py-0.5"
                          >
                            <input
                              type="hidden"
                              name="organizationId"
                              value={org.id}
                            />
                            <input
                              type="hidden"
                              name="teamMemberId"
                              value={tm.id}
                            />
                            <span>{tm.email}</span>
                            {#if org.role === "owner" || org.role === "admin"}
                              <button
                                type="submit"
                                class="text-destructive ml-1 cursor-pointer"
                                aria-label={`Remove ${tm.email} from ${t.name}`}
                              >
                                ×
                              </button>
                            {/if}
                          </form>
                        {/each}
                      </div>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </section>
      {/each}
    {/if}
  </div>
</div>
