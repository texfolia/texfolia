import { IconCopy, IconLink } from "@tabler/icons-react";
import { useLiveQuery } from "@tanstack/react-db";
import { Button } from "@texfolia/ui/components/button";
import { Input } from "@texfolia/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import { useEffect, useMemo, useState } from "react";
import * as v from "valibot";

import {
  type ProjectRole,
  projectRoleLabels,
  projectRoles,
} from "#/lib/projects/roles";
import {
  createShareLink,
  listShareLinks,
  revokeShareLink,
} from "#/lib/sharing/project-sharing.functions";
import {
  createShareLinkSchema,
  projectRoleSchema,
} from "#/lib/sharing/project-sharing.schema";
import { sharePath } from "#/lib/sharing/share-token";
import {
  createShareLinksStore,
  type ShareLinksApi,
} from "#/lib/sharing/sharing-collections";

const roleOptions = [...projectRoles].reverse();

const shareLinksApi: ShareLinksApi = {
  listShareLinks: (projectId) => listShareLinks({ data: { projectId } }),
  createShareLink: (data) => createShareLink({ data }),
  revokeShareLink: (data) => revokeShareLink({ data }),
};

export function ProjectShareLinks({ projectId }: { projectId: string }) {
  const store = useMemo(
    () => createShareLinksStore(projectId, shareLinksApi),
    [projectId],
  );
  const { data: links } = useLiveQuery(store.links);
  const [role, setRole] = useState<ProjectRole>("viewer");
  const [recipientEmail, setRecipientEmail] = useState("");
  // The full link is only available right after creation.
  const [created, setCreated] = useState<{ id: string; url: string }>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void store.refresh().catch(() => {
      setError("Could not load share links. Refresh to try again.");
    });
    return () => {
      void store.cleanup();
    };
  }, [store]);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied.");
    } catch {
      setError("Copy failed. Select the link and copy it manually.");
    }
  }

  return (
    <div
      aria-label="Share links"
      role="group"
      className="flex flex-col gap-2 border-t p-2"
    >
      <h3 className="flex items-center gap-1.5 font-medium">
        <IconLink className="size-3.5" aria-hidden />
        Share links
      </h3>
      <p className="text-muted-foreground">
        Anyone with a view link can open the project without signing in. Comment
        and edit links ask people to sign in first. Links don’t expire; revoking
        one ends access for everyone who used it.
      </p>
      {links.length > 0 && (
        <ul className="divide-y rounded-sm border">
          {links.map((link) => (
            <li key={link.id} className="flex flex-col gap-1 px-2 py-1.5">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block">{projectRoleLabels[link.role]}</span>
                  <span className="text-muted-foreground">
                    Created {new Date(link.createdAt).toLocaleDateString()}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={link.id.startsWith("optimistic:")}
                  aria-label={`Revoke ${projectRoleLabels[link.role]} link created ${new Date(link.createdAt).toLocaleString()}`}
                  onClick={() => {
                    setError("");
                    setNotice("");
                    if (created?.id === link.id) setCreated(undefined);
                    void store
                      .revoke(link.id)
                      .then(() => {
                        setNotice("Link revoked. It stops working right away.");
                      })
                      .catch((failure: unknown) => {
                        setError(
                          failure instanceof Error
                            ? failure.message
                            : "Share links could not be updated. Try again.",
                        );
                      });
                  }}
                >
                  Revoke
                </Button>
              </div>
              {created?.id === link.id && (
                <div className="flex gap-1">
                  <Input
                    readOnly
                    value={created.url}
                    aria-label="New share link"
                    onFocus={(event) => event.currentTarget.select()}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="Copy share link"
                    onClick={() => void copy(created.url)}
                  >
                    <IconCopy />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        aria-label="Create share link"
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (creating) return;
          const trimmedEmail = recipientEmail.trim();
          const parsed = v.safeParse(createShareLinkSchema, {
            projectId,
            role,
            ...(trimmedEmail ? { recipientEmail: trimmedEmail } : {}),
          });
          if (!parsed.success) {
            setError(
              "Enter a valid email address, or leave it blank to create a link without emailing anyone.",
            );
            return;
          }
          setCreating(true);
          setError("");
          setNotice("");
          void store
            .create({
              role: parsed.output.role,
              recipientEmail: parsed.output.recipientEmail,
            })
            .then(async (link) => {
              const url = new URL(sharePath(link.token), window.location.origin)
                .href;
              setCreated({ id: link.id, url });
              setRecipientEmail("");
              await navigator.clipboard.writeText(url).catch(() => {});
              if (link.notification === "queued")
                setNotice(
                  `Link created. We’re emailing it to ${parsed.output.recipientEmail}. Copy it now if you also need it; it won’t be shown again.`,
                );
              else if (link.notification === "failed")
                setNotice(
                  "Link created, but the email could not be sent. Copy it now; it won’t be shown again.",
                );
              else
                setNotice(
                  "Link created. Copy it now; it won’t be shown again.",
                );
            })
            .catch((failure: unknown) => {
              setError(
                failure instanceof Error
                  ? failure.message
                  : "Share links could not be updated. Try again.",
              );
            })
            .finally(() => {
              setCreating(false);
            });
        }}
      >
        <label className="block flex flex-col gap-1">
          <span>Email link to (optional)</span>
          <Input
            name="recipientEmail"
            type="email"
            placeholder="reviewer@example.com"
            autoComplete="email"
            value={recipientEmail}
            disabled={creating}
            onChange={(event) => setRecipientEmail(event.target.value)}
          />
        </label>
        <div className="flex gap-1">
          <NativeSelect
            aria-label="Share link access"
            value={role}
            disabled={creating}
            onChange={(event) => {
              const parsed = v.safeParse(projectRoleSchema, event.target.value);
              if (parsed.success) setRole(parsed.output);
            }}
            className="min-w-0 flex-1"
          >
            {roleOptions.map((option) => (
              <NativeSelectOption key={option} value={option}>
                {projectRoleLabels[option]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button type="submit" size="sm" disabled={creating}>
            {creating
              ? "Working…"
              : recipientEmail.trim()
                ? "Create & email"
                : "Create link"}
          </Button>
        </div>
      </form>
      {error && (
        <p role="alert" className="text-destructive wrap-anywhere">
          {error}
        </p>
      )}
      <p role="status" className="text-muted-foreground empty:hidden">
        {notice}
      </p>
    </div>
  );
}
