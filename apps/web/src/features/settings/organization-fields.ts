export type OrganizationConfirmation = {
  title: string;
  description: string;
  label: string;
  typeName?: string;
  action: () => Promise<void>;
};

export type OrganizationActions = {
  pending: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  confirm: (prompt: OrganizationConfirmation) => void;
};

export function handleOrgResult(result: {
  error?: { message?: string } | null;
}) {
  if (result.error)
    throw new Error(
      result.error.message ?? "The organization could not be updated.",
    );
}
