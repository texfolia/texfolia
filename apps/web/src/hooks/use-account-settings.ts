import { useEffect, useState } from "react";

import { holdAccountSettings } from "#/lib/settings/account-settings.browser";

/**
 * Holds the user's settings documents while mounted. The page's providers
 * share one connection to them.
 */
export function useAccountSettings(userId: string) {
  const [held] = useState(() => holdAccountSettings(userId));
  // Holds again in the effect, so a remount (as in Strict Mode) keeps it.
  useEffect(() => {
    const again = holdAccountSettings(userId);
    held.release();
    return again.release;
  }, [held, userId]);
  return held.account;
}
