import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import * as v from "valibot";

import { authClient, authData } from "#lib/auth-client.ts";
import { LocalDate } from "#lib/components/local-date.tsx";
import {
  SettingsItem,
  SettingsPage,
  SettingsSection,
} from "#lib/components/settings/settings-ui.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { requestErrorMessage } from "#lib/request-error.ts";
import {
  connectionsQuery,
  revokeClient,
} from "#lib/settings/connections.functions.ts";

export const Route = createFileRoute("/_app/settings/connections")({
  validateSearch: v.object({
    error: v.optional(v.fallback(v.string(), "unknown")),
  }),
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(connectionsQuery),
  head: () => ({ meta: [{ title: "Connections | Texfolia" }] }),
  component: ConnectionsPage,
});

type Provider = {
  id: "github" | "gitlab" | "google" | "microsoft";
  label: string;
  description: string;
  scopes?: string[];
};

const providers: readonly Provider[] = [
  {
    id: "github",
    label: "GitHub",
    description: "Sign-in and Git repositories",
    scopes: ["repo"],
  },
  {
    id: "gitlab",
    label: "GitLab",
    description: "Sign-in and Git repositories",
    scopes: ["read_repository", "write_repository"],
  },
  { id: "google", label: "Google", description: "Sign-in" },
  { id: "microsoft", label: "Microsoft", description: "Sign-in" },
];

function ConnectionsPage() {
  const { accounts, clients } = useSuspenseQuery(connectionsQuery).data;
  const { error: linkError } = Route.useSearch();
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: connectionsQuery.queryKey });
  const connect = useMutation({
    // Without an error, the browser is on its way to the provider.
    mutationFn: ({ id, scopes }: Provider) =>
      authData(
        authClient.linkSocial({
          provider: id,
          callbackURL: "/settings/connections",
          scopes,
        }),
      ),
  });
  const disconnect = useMutation({
    mutationFn: (accountId: string) =>
      authData(authClient.unlinkAccount({ accountId })),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: (clientId: string) => revokeClient({ data: clientId }),
    onSuccess: refresh,
  });
  const failure = connect.error ?? disconnect.error ?? revoke.error;

  return (
    <SettingsPage
      title="Connected accounts"
      description="OAuth providers, Git hosts, and MCP clients linked to your account."
    >
      <Alert.Notice variant="error">
        {failure
          ? requestErrorMessage(failure, "The connection could not be changed.")
          : linkError && `Connection error: ${linkError}`}
      </Alert.Notice>

      <SettingsSection title="Sign-in & Git providers" flush>
        <div className="divide-border divide-y">
          {providers.map((provider) => {
            const { id, label, description } = provider;
            const account = accounts.find(
              ({ providerId }) => providerId === id,
            );
            return (
              <SettingsItem
                key={id}
                title={label}
                detail={
                  account ? (
                    <>
                      Connected <LocalDate value={account.createdAt} />
                    </>
                  ) : (
                    description
                  )
                }
              >
                {account ? (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Disconnect ${label}`}
                    loading={
                      disconnect.isPending &&
                      disconnect.variables === account.id
                    }
                    onClick={() => disconnect.mutate(account.id)}
                  >
                    Disconnect
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Connect ${label}`}
                    loading={connect.isPending && connect.variables.id === id}
                    onClick={() => connect.mutate(provider)}
                  >
                    Connect
                  </Button>
                )}
              </SettingsItem>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection title="MCP & OAuth clients" flush>
        {clients.length === 0 ? (
          <p className="text-muted-foreground p-6 text-center text-[0.8125rem]">
            No apps connected.
          </p>
        ) : (
          <div className="divide-border divide-y">
            {clients.map(({ id, clientId, name, scopes }) => (
              <SettingsItem
                key={id}
                title={name}
                detail={<span className="font-mono">{scopes}</span>}
              >
                <Button
                  variant="destructive-outline"
                  size="xs"
                  aria-label={`Revoke ${name}`}
                  loading={revoke.isPending && revoke.variables === clientId}
                  onClick={() => revoke.mutate(clientId)}
                >
                  Revoke
                </Button>
              </SettingsItem>
            ))}
          </div>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
