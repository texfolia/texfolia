import { DrizzleQueryError } from "drizzle-orm/errors";
import type { DatabaseError } from "pg";

import { RequestError } from "#lib/request-error.ts";

/** Says which name is taken, when that is why a write to the database failed. */
export function refuseTakenName(error: unknown): never {
  if (!(error instanceof DrizzleQueryError)) throw error;
  const { constraint, detail = "" } = (error.cause ?? {}) as DatabaseError;
  const [, values = ""] = /\)=\((.*)\) already exists\.$/s.exec(detail) ?? [];
  if (constraint === "project_organization_id_name_idx") {
    const name = values.split(", ").slice(1).join(", ");
    throw new RequestError(409, `There is already a project named “${name}”.`);
  }
  if (constraint === "nodes_sibling_name_unique") {
    const lower = values.split(", ").slice(2).join(", ");
    // The index holds names in lower case.
    const name =
      error.params.find(
        (param) => typeof param === "string" && param.toLowerCase() === lower,
      ) ?? lower;
    throw new RequestError(
      409,
      `There is already a file or folder named “${name}” here.`,
    );
  }
  throw error;
}
