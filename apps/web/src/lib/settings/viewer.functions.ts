import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";

import {
  initialAppearance,
  themeCookie,
} from "#lib/editor/themes/theme-cookie.ts";
import { user } from "#lib/server/db/schema.ts";

import { updateSettings } from "./settings.functions.ts";
import {
  defaultSettings,
  parseSettings,
  type Settings,
  type SettingsPatch,
} from "./settings.schema.ts";

const getViewer = createServerFn().handler(async ({ context }) => {
  if (!context.user)
    return {
      user: null,
      settings: {
        ...defaultSettings,
        appearance: initialAppearance(getCookie(themeCookie)),
      },
    };
  const { id, name, email } = context.user;
  const [row] = await context.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  return { user: { id, name, email }, settings: parseSettings(row?.settings) };
});

/** The person using the app, and their settings. Signing in or out reloads the page. */
export const viewerQuery = queryOptions({
  queryKey: ["viewer"],
  queryFn: () => getViewer(),
  staleTime: Infinity,
});

export function useSettings() {
  return useSuspenseQuery({
    ...viewerQuery,
    select: ({ settings }) => settings,
  }).data;
}

/** Shows settings the server has just returned, without asking for them again. */
export function showSettings(queryClient: QueryClient, settings: Settings) {
  queryClient.setQueryData(
    viewerQuery.queryKey,
    (viewer) => viewer && { ...viewer, settings },
  );
}

/** Saves some settings, and shows what they all are now. */
export function useSettingsChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsPatch) => updateSettings({ data: patch }),
    onSuccess: (settings) => showSettings(queryClient, settings),
  });
}
