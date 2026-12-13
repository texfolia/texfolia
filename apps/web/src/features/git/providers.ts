export type GitProviderAdapter = {
  id: string;
  label: string;
  host: string;
  scopes: readonly string[];
  tokenUsername: string;
  isRepositoryPath(segments: readonly string[]): boolean;
  exampleUrl: string;
};

export const gitProviders = [
  {
    id: "github",
    label: "GitHub",
    host: "github.com",
    scopes: ["repo"],
    tokenUsername: "oauth2",
    isRepositoryPath: (segments: readonly string[]) => segments.length === 2,
    exampleUrl: "https://github.com/owner/repository",
  },
  {
    id: "gitlab",
    label: "GitLab",
    host: "gitlab.com",
    scopes: ["read_repository", "write_repository"],
    tokenUsername: "oauth2",
    isRepositoryPath: (segments: readonly string[]) => segments.length >= 2,
    exampleUrl: "https://gitlab.com/group/project",
  },
] as const satisfies readonly GitProviderAdapter[];

export type GitProvider = (typeof gitProviders)[number]["id"];
export const gitProviderIds = gitProviders.map((p) => p.id) as [
  GitProvider,
  ...GitProvider[],
];

export function isGitProvider(id: string): id is GitProvider {
  return gitProviders.some((p) => p.id === id);
}

export function gitProvider(id: GitProvider) {
  const adapter = gitProviders.find((p) => p.id === id);
  if (!adapter) throw new Error(`Unknown Git provider: ${id}`);
  return adapter;
}

export function gitProviderForHost(host: string) {
  return gitProviders.find((p) => p.host === host) ?? null;
}

export function hasRepositoryAccess(
  provider: GitProvider,
  scope: string | null | undefined,
) {
  const granted = scope?.split(/[ ,]+/) ?? [];
  return gitProvider(provider).scopes.every((s) => granted.includes(s));
}

export const gitHostsLabel = gitProviders.map((p) => p.host).join(" or ");
