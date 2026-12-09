import * as v from "valibot";

import type { UsageRunFilters } from "./usage-analytics";

const filterValue = v.optional(
  v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
);

/** Server-side check of the detail view's filters. */
export const usageRunFiltersSchema = v.object({
  memberId: filterValue,
  projectId: filterValue,
  model: filterValue,
  provider: filterValue,
  threadId: filterValue,
}) satisfies v.GenericSchema<UsageRunFilters>;
