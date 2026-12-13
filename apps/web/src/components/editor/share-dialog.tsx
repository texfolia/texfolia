import { revalidate } from "@solidjs/router";
import { Button } from "@ui-sdk/solid/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";

import { ProjectAccess } from "#/components/editor/project-access";
import {
  addShareLink,
  loadLinks,
  removeShareLink,
} from "#/lib/projects/sharing";

const linkTypes = [
  { role: "viewer", label: "Create view link" },
  { role: "commenter", label: "Create comment link" },
  { role: "editor", label: "Create edit link" },
] as const;

export function ShareDialog(props: { projectId: string }) {
  const [open, setOpen] = createSignal(false);
  const [link, setLink] = createSignal<{ id: string; url: string }>();
  const [status, setStatus] = createSignal("");
  const [pending, setPending] = createSignal(false);
  let recipient: HTMLInputElement | undefined;
  const data = createMemo(() =>
    open() ? loadLinks(props.projectId) : undefined,
  );

  async function run(operation: () => Promise<void>) {
    if (pending()) return;
    setPending(true);
    setStatus("");
    try {
      await operation();
    } catch {
      setStatus("Could not update share links. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open()} onOpenChange={(value) => setOpen(value)}>
      <DialogTrigger class="secondary">Share</DialogTrigger>
      <DialogContent class="share-dialog border-control rounded-xl border bg-white p-5 shadow-xl">
        <DialogTitle class="text-xl font-semibold">
          Share this project
        </DialogTitle>
        <DialogDescription class="text-muted-foreground mt-2 text-sm">
          View links work without an account. Comment and edit links require
          sign-in.
        </DialogDescription>
        <Loading fallback={<p class="mt-4">Loading share links…</p>}>
          <Show
            when={data()?.canManage}
            fallback={
              <p class="mt-4">
                Ask a project manager to create or revoke links.
              </p>
            }
          >
            <div class="mt-4 flex flex-wrap gap-2">
              <For each={linkTypes}>
                {(type) => (
                  <Button
                    class="secondary"
                    disabled={pending()}
                    onClick={() =>
                      run(async () => {
                        const created = await addShareLink({
                          projectId: props.projectId,
                          role: type.role,
                          ...(recipient?.value.trim()
                            ? { recipientEmail: recipient.value.trim() }
                            : {}),
                        });
                        setLink({
                          id: created.id,
                          url: new URL(created.path, window.location.origin)
                            .href,
                        });
                        await revalidate("project-share-links");
                      })
                    }
                  >
                    {type.label}
                  </Button>
                )}
              </For>
            </div>
            <Field class="mt-3 grid gap-1">
              <FieldLabel>Email a copy of the new link (optional)</FieldLabel>
              <Input
                class="input"
                type="email"
                ref={(element) => {
                  recipient = element;
                }}
              />
            </Field>
            <Show when={link()}>
              {(created) => (
                <div class="mt-4 grid gap-2">
                  <output aria-label="New share link" class="text-sm break-all">
                    {created().url}
                  </output>
                  <Button
                    class="secondary justify-self-start"
                    onClick={async () => {
                      await navigator.clipboard.writeText(created().url);
                      setStatus("Link copied.");
                    }}
                  >
                    Copy link
                  </Button>
                </div>
              )}
            </Show>
            <ul class="divide-divider mt-4 divide-y">
              <For each={data()?.links}>
                {(previous) => (
                  <li class="flex items-center justify-between gap-4 py-2">
                    <span>{previous.role}</span>
                    <Button
                      class="secondary"
                      disabled={pending()}
                      onClick={() =>
                        run(async () => {
                          await removeShareLink(props.projectId, previous.id);
                          if (link()?.id === previous.id) setLink(undefined);
                          await revalidate("project-share-links");
                        })
                      }
                    >
                      Revoke
                    </Button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Loading>
        <Show when={open()}>
          <Loading fallback={<p>Loading project access…</p>}>
            <ProjectAccess projectId={props.projectId} />
          </Loading>
        </Show>
        <p class="mt-2 text-sm" role="status">
          {status()}
        </p>
        <DialogClose class="secondary mt-3">Close</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
