import { Check, Link2, Share, X } from "@lucide/solid";
import { revalidate } from "@solidjs/router";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  createMemo,
  createSignal,
  For,
  Loading,
  onCleanup,
  Show,
} from "solid-js";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import {
  addShareLink,
  loadLinks,
  loadProjectAccess,
  removeShareLink,
} from "~/data/projects/sharing";
import {
  projectRoleLinkTitles,
  projectRoleVerbs,
  type ProjectRole,
} from "~/lib/projects/roles";

import { AccessSection, type ShareProps } from "./share-access";
import { ShareSelect, roles, isRole } from "./share-fields";

import styles from "./share-dialog.module.css";

type SessionLink = { id: string; url: string };

function LinkSection(props: ShareProps) {
  const data = createMemo(() => loadLinks(props.projectId));
  const [role, setRole] = createSignal<ProjectRole>("viewer");
  const [made, setMade] = createSignal<
    Partial<Record<ProjectRole, SessionLink>>
  >({});
  const [copied, setCopied] = createSignal(false);
  const [pending, setPending] = createSignal(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  onCleanup(() => clearTimeout(copiedTimer));
  const current = () => {
    const link = made()[role()];
    return link && data()?.links.some((item) => item.id === link.id)
      ? link
      : undefined;
  };

  async function create(recipientEmail?: string) {
    const selected = role();
    const created = await addShareLink({
      projectId: props.projectId,
      role: selected,
      ...(recipientEmail ? { recipientEmail } : {}),
    });
    const link = {
      id: created.id,
      url: new URL(created.path, window.location.origin).href,
    };
    setMade((links) => ({ ...links, [selected]: link }));
    await revalidate(loadLinks.keyFor(props.projectId));
    return link;
  }

  async function run(action: string, work: () => Promise<string>) {
    if (pending()) return;
    setPending(true);
    setCopied(false);
    try {
      props.onStatus(await work());
    } catch {
      props.onStatus(`Could not ${action}. Try again.`);
    } finally {
      setPending(false);
    }
  }

  function copy() {
    return run("create a link", async () => {
      const link = current() ?? (await create());
      try {
        await navigator.clipboard.writeText(link.url);
      } catch {
        return "Link ready. Copy it from the field below.";
      }
      setCopied(true);
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => setCopied(false), 2000);
      return "Link copied.";
    });
  }

  function revoke(id: string) {
    return run("revoke the link", async () => {
      await removeShareLink(props.projectId, id);
      await revalidate(loadLinks.keyFor(props.projectId));
      return "Link revoked. People who used it keep any access it gave.";
    });
  }

  function send(form: HTMLFormElement) {
    const email = String(new FormData(form).get("email") ?? "").trim();
    if (!email) return;
    void run("send the link", async () => {
      await create(email);
      form.reset();
      return `Sent a ${projectRoleVerbs[role()]} link to ${email}.`;
    });
  }

  const numbered = createMemo(() => {
    const counts: Partial<Record<ProjectRole, number>> = {};
    return (data()?.links ?? []).map((link) => {
      counts[link.role] = (counts[link.role] ?? 0) + 1;
      const kind = projectRoleLinkTitles[link.role];
      return { ...link, label: `${kind} link ${counts[link.role]}` };
    });
  });

  return (
    <Show
      when={data()?.canManage}
      fallback={
        <p class={styles.hint}>Ask a project manager for an invite link.</p>
      }
    >
      <section class={styles.section} aria-labelledby="share-link">
        <h3 id="share-link" class={styles.heading}>
          Invite link
        </h3>
        <div class={styles.person}>
          <span class={styles.createIcon} aria-hidden="true">
            <Link2 />
          </span>
          <span class={styles.personText}>
            <span class={styles.personName}>Anyone with the link</span>
            <span class={styles.personEmail}>
              {role() === "viewer"
                ? "Opens without an account"
                : "Asks people to sign in first"}
            </span>
          </span>
          <ShareSelect
            label="Link access"
            value={role()}
            disabled={pending()}
            choices={roles}
            onChange={(value) => {
              if (isRole(value)) {
                setRole(value);
                setCopied(false);
              }
            }}
          />
          <Button
            variant="outline"
            size="sm"
            class={styles.copy}
            disabled={pending()}
            data-copied={copied() ? "" : undefined}
            onClick={copy}
          >
            <Show when={copied()} fallback={<Link2 aria-hidden="true" />}>
              <Check aria-hidden="true" />
            </Show>
            {copied() ? "Copied" : "Copy link"}
          </Button>
        </div>
        <Show when={current()}>
          {(link) => (
            <Input
              readonly
              aria-label="New share link"
              class={styles.linkField}
              value={link().url}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </Show>
        <form
          class={styles.inviteActions}
          onSubmit={(event) => {
            event.preventDefault();
            send(event.currentTarget);
          }}
        >
          <Field class="min-w-0 flex-1">
            <FieldLabel class="sr-only">Email the link</FieldLabel>
            <Input
              name="email"
              type="email"
              placeholder="Email the link to someone"
              class={styles.linkField}
            />
          </Field>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={pending()}
          >
            Send link
          </Button>
        </form>
        <Show when={numbered().length > 0}>
          <ul class={styles.links} aria-label="Active links">
            <For each={numbered()} keyed={(link) => link.id}>
              {(link) => (
                <li class="flex min-h-8 items-center gap-2 text-xs">
                  <span>{link().label}</span>
                  <Show when={made()[link().role]?.id === link().id}>
                    <span class={styles.personEmail}>Created just now</span>
                  </Show>
                  <Button
                    variant="ghost"
                    size="xs"
                    class="ms-auto"
                    disabled={pending()}
                    aria-label={`Revoke ${link().label}`}
                    data-agent-confirm={`Turns off ${link().label.toLowerCase()} for everyone who has it`}
                    onClick={() => revoke(link().id)}
                  >
                    Revoke
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
    </Show>
  );
}

function ShareSkeleton(props: { link?: boolean }) {
  return (
    <div class={styles.section} aria-busy="true">
      <Show when={!props.link}>
        <Skeleton class="mb-4 h-[38px] w-full" />
      </Show>
      <Skeleton class="mb-1 h-4 w-24" />
      <div class={styles.person}>
        <Skeleton class="size-7 rounded-full" />
        <span class={styles.personText}>
          <Skeleton class="mb-1 h-3.5 w-1/2" />
          <Skeleton class="h-3 w-2/3" />
        </span>
        <Show when={props.link}>
          <Skeleton class="h-7 w-[5.5rem]" />
        </Show>
        <Skeleton class="h-7 w-16" />
      </div>
      <Show
        when={props.link}
        fallback={<Skeleton class="h-[1.21875rem] w-44" />}
      >
        <div class={styles.inviteActions}>
          <Skeleton class="h-8 flex-1" />
          <Skeleton class="h-8 w-16" />
        </div>
      </Show>
    </div>
  );
}

export function ShareDialog(props: { projectId: string }) {
  const [open, setOpen] = createSignal(false);
  const [status, setStatus] = createSignal("");
  const prefetch = () => {
    void loadProjectAccess(props.projectId);
    void loadLinks(props.projectId);
  };

  return (
    <Dialog
      open={open()}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) setStatus("");
      }}
    >
      <DialogTrigger
        aria-label="Share"
        title="Share"
        onPointerEnter={prefetch}
        onFocus={prefetch}
      >
        <Share aria-hidden="true" />
        <span class="hidden sm:inline">Share</span>
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent
        class={styles.dialog}
        initialFocus={() =>
          document.querySelector<HTMLElement>(
            `.${styles.dialog} [data-slot="combobox-input"]`,
          ) ?? null
        }
      >
        <header class="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
          <div class="grid gap-0.5">
            <DialogTitle class="m-0 text-[15px] leading-tight font-semibold">
              Share this project
            </DialogTitle>
            <DialogDescription class="text-muted-foreground m-0 text-xs">
              Invite people by email, or send a link.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close" class={styles.close}>
            <X aria-hidden="true" />
          </DialogClose>
        </header>
        <div class="grid content-start gap-5 overflow-y-auto px-5 pb-4">
          <Show when={open() && props.projectId} keyed>
            {(projectId) => (
              <>
                <Loading fallback={<ShareSkeleton />}>
                  <AccessSection projectId={projectId} onStatus={setStatus} />
                </Loading>
                <Loading fallback={<ShareSkeleton link />}>
                  <LinkSection projectId={projectId} onStatus={setStatus} />
                </Loading>
              </>
            )}
          </Show>
        </div>
        <p class={styles.status} role="status">
          {status()}
        </p>
      </DialogContent>
    </Dialog>
  );
}
