import {
  clearCollaborationCaches,
  stopDocumentCaching,
} from "#/lib/collaboration/browser";

import { authClient } from "./auth-client";
import { closeAccountSettings } from "./settings/account-settings.browser";

export async function signOut(userId: string) {
  const result = await authClient.signOut();
  if (result.error) throw new Error("Could not sign out. Try again.");
  stopDocumentCaching();
  // This tab's settings documents close their caches before they are
  // deleted, or deleting them would start a second navigation to "/".
  closeAccountSettings(userId);
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    await clearCollaborationCaches(userId);
  } catch {
    throw new Error(
      "You are signed out, but local document copies could not be removed. Close other Texfolia tabs and choose Sign out to retry. If this continues, clear Texfolia’s site data in your browser.",
    );
  }
}
