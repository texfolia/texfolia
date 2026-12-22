<script lang="ts">
  import { authClient } from "#lib/auth-client.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Empty from "#lib/components/ui/empty/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let name = $state("");
  let slug = $state("");
  let inviteEmail = $state("");
  let inviteRole = $state<string | null>("member");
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
      role: inviteRole === "admin" ? "admin" : "member",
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

<div class="flex flex-col gap-6">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="flex flex-col gap-1">
      <h1 class="text-xl font-semibold tracking-tight">Organizations</h1>
      <p class="text-muted-foreground text-[0.8125rem]">
        Share LaTeX projects, teams, and seats with your lab or group.
      </p>
    </div>
    <Button href="#create-organization" variant="outline" size="sm">
      New organization
    </Button>
  </header>

  {#if form?.error}
    <Alert.Root variant="error">
      <Alert.Description>{form.error}</Alert.Description>
    </Alert.Root>
  {/if}

  <Frame.Root>
    <Frame.Header>
      <Frame.Title>Create organization</Frame.Title>
    </Frame.Header>
    <Frame.Panel>
      <form
        id="create-organization"
        onsubmit={createOrg}
        class="flex flex-col gap-3.5"
      >
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field.Root>
            <Field.Label>Organization name</Field.Label>
            <Input bind:value={name} placeholder="Applied Math Lab" required />
          </Field.Root>
          <Field.Root>
            <Field.Label>Slug</Field.Label>
            <Input bind:value={slug} placeholder="applied-math-lab" />
          </Field.Root>
        </div>
        {#if message}
          <Alert.Root variant="error">
            <Alert.Description>{message}</Alert.Description>
          </Alert.Root>
        {/if}
        <div>
          <Button type="submit" size="sm" loading={busy}>
            Create organization
          </Button>
        </div>
      </form>
    </Frame.Panel>
  </Frame.Root>

  <div class="flex flex-col gap-5">
    {#if data.organizations.length === 0}
      <Empty.Root>
        <Empty.Header>
          <Empty.Title>No organizations yet</Empty.Title>
          <Empty.Description>
            Create an organization above to collaborate with shared seats and
            teams.
          </Empty.Description>
        </Empty.Header>
      </Empty.Root>
    {:else}
      {#each data.organizations as org (org.id)}
        <Frame.Root>
          <Frame.Header>
            <div class="flex flex-col gap-0.5">
              <Frame.Title>{org.name}</Frame.Title>
              <Frame.Description>/{org.slug}</Frame.Description>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{org.role}</Badge>
              {#if org.role === "owner" || org.role === "admin"}
                <Button
                  variant="outline"
                  size="xs"
                  onclick={() =>
                    (inviteOrgId = inviteOrgId === org.id ? "" : org.id)}
                >
                  Invite member
                </Button>
              {/if}
              <form method="POST" action="?/leaveOrg">
                <input type="hidden" name="organizationId" value={org.id} />
                <Button type="submit" variant="ghost" size="xs">Leave</Button>
              </form>
            </div>
          </Frame.Header>

          <Frame.Panel>
            <div class="flex flex-col gap-5">
              {#if inviteOrgId === org.id}
                <form
                  onsubmit={(e) => inviteMember(e, org.id)}
                  class="flex flex-wrap items-end gap-2"
                >
                  <Input
                    type="email"
                    size="sm"
                    bind:value={inviteEmail}
                    placeholder="teammate@university.edu"
                    aria-label="Teammate email"
                    required
                    class="min-w-48 flex-1"
                  />
                  <Select.Root bind:value={inviteRole}>
                    <Select.Trigger size="sm" aria-label="Invitation role">
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value="member" label="Member">
                        Member
                      </Select.Item>
                      <Select.Item value="admin" label="Admin">
                        Admin
                      </Select.Item>
                    </Select.Content>
                  </Select.Root>
                  <Button type="submit" size="sm" loading={busy}>
                    Send invite
                  </Button>
                </form>
              {/if}

              <div class="flex flex-col gap-2">
                <span class="text-sm font-medium">
                  Members ({org.members.length})
                </span>
                <div
                  class="border-border divide-border divide-y overflow-hidden rounded-lg border"
                >
                  {#each org.members as m (m.id)}
                    <div
                      class="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div class="flex min-w-0 flex-col gap-0.5">
                        <span class="text-sm font-medium">
                          {m.name || m.email}
                        </span>
                        <span class="text-muted-foreground text-xs">
                          {m.email}
                        </span>
                      </div>
                      <div class="flex flex-wrap items-center gap-2">
                        {#if (org.role === "owner" || org.role === "admin") && m.userId !== data.currentUserId}
                          <form
                            method="POST"
                            action="?/changeRole"
                            class="flex flex-wrap items-center gap-2"
                          >
                            <input
                              type="hidden"
                              name="organizationId"
                              value={org.id}
                            />
                            <input type="hidden" name="memberId" value={m.id} />
                            <Select.Root name="role" defaultValue={m.role}>
                              <Select.Trigger
                                size="sm"
                                aria-label={`Role for ${m.email}`}
                              >
                                <Select.Value />
                              </Select.Trigger>
                              <Select.Content>
                                <Select.Item value="member" label="Member">
                                  Member
                                </Select.Item>
                                <Select.Item value="admin" label="Admin">
                                  Admin
                                </Select.Item>
                                {#if org.role === "owner"}
                                  <Select.Item value="owner" label="Owner">
                                    Owner
                                  </Select.Item>
                                {/if}
                              </Select.Content>
                            </Select.Root>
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
                            <Button
                              type="submit"
                              variant="destructive-outline"
                              size="xs"
                            >
                              Remove
                            </Button>
                          </form>
                        {:else}
                          <Badge variant="secondary">{m.role}</Badge>
                        {/if}
                      </div>
                    </div>
                  {/each}
                </div>
              </div>

              {#if org.invitations.length > 0}
                <div class="flex flex-col gap-2">
                  <span class="text-sm font-medium">
                    Pending invitations ({org.invitations.length})
                  </span>
                  <div
                    class="border-border divide-border divide-y overflow-hidden rounded-lg border"
                  >
                    {#each org.invitations as inv (inv.id)}
                      <div
                        class="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <span class="text-muted-foreground text-xs">
                          {inv.email} ({inv.role ?? "member"})
                        </span>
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
                            <Button
                              type="submit"
                              variant="destructive-outline"
                              size="xs"
                            >
                              Revoke
                            </Button>
                          </form>
                        {/if}
                      </div>
                    {/each}
                  </div>
                </div>
              {/if}

              <div class="flex flex-col gap-2">
                <span class="text-sm font-medium">
                  Teams ({org.teams.length})
                </span>
                {#if org.role === "owner" || org.role === "admin"}
                  <form
                    method="POST"
                    action="?/createTeam"
                    class="flex flex-wrap items-end gap-2"
                  >
                    <input type="hidden" name="organizationId" value={org.id} />
                    <Input
                      size="sm"
                      name="name"
                      aria-label="Team name"
                      placeholder="New team name"
                      required
                      class="min-w-48 flex-1"
                    />
                    <Button type="submit" variant="outline" size="sm">
                      Create team
                    </Button>
                  </form>
                {/if}

                {#if org.teams.length > 0}
                  <div
                    class="border-border divide-border divide-y overflow-hidden rounded-lg border"
                  >
                    {#each org.teams as t (t.id)}
                      <div class="flex flex-col gap-3 px-4 py-3">
                        <div class="flex items-center justify-between gap-2">
                          <h3 class="text-sm font-medium">{t.name}</h3>
                          {#if org.role === "owner" || org.role === "admin"}
                            <form method="POST" action="?/deleteTeam">
                              <input
                                type="hidden"
                                name="organizationId"
                                value={org.id}
                              />
                              <input type="hidden" name="teamId" value={t.id} />
                              <Button
                                type="submit"
                                variant="destructive-outline"
                                size="xs"
                              >
                                Delete team
                              </Button>
                            </form>
                          {/if}
                        </div>

                        {#if (org.role === "owner" || org.role === "admin") && org.members.length > 0}
                          <form
                            method="POST"
                            action="?/addTeamMember"
                            class="flex flex-wrap items-end gap-2"
                          >
                            <input
                              type="hidden"
                              name="organizationId"
                              value={org.id}
                            />
                            <input type="hidden" name="teamId" value={t.id} />
                            <Select.Root
                              name="userId"
                              defaultValue={org.members[0]?.userId}
                            >
                              <Select.Trigger
                                size="sm"
                                aria-label={`Add member to ${t.name}`}
                              >
                                <Select.Value />
                              </Select.Trigger>
                              <Select.Content>
                                {#each org.members as m (m.userId)}
                                  <Select.Item value={m.userId} label={m.email}>
                                    {m.email}
                                  </Select.Item>
                                {/each}
                              </Select.Content>
                            </Select.Root>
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
                                class="bg-muted inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs"
                              >
                                <input
                                  type="hidden"
                                  name="organizationId"
                                  value={org.id}
                                />
                                <input
                                  type="hidden"
                                  name="teamId"
                                  value={t.id}
                                />
                                <input
                                  type="hidden"
                                  name="userId"
                                  value={tm.userId}
                                />
                                <span>{tm.email}</span>
                                {#if org.role === "owner" || org.role === "admin"}
                                  <button
                                    type="submit"
                                    class="text-destructive-foreground cursor-pointer border-0 bg-transparent px-0.5 font-semibold"
                                    aria-label={`Remove ${tm.email} from ${t.name}`}
                                  >
                                    ×
                                  </button>
                                {/if}
                              </form>
                            {/each}
                          </div>
                        {/if}
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          </Frame.Panel>
        </Frame.Root>
      {/each}
    {/if}
  </div>
</div>
