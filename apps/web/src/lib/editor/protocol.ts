/** Closes a connection whose user may no longer open the project or file. */
export const ACCESS_REVOKED = 4403;

/** What a tab tells the project's room about the person using it. */
export interface Presence {
  /** Names the tab, because one person can have several open. */
  clientId: string;
  name: string;
  /** The file they are in. */
  nodeId: string | null;
}

/** Someone who has the project open. The room vouches for the user id. */
export type Person = Presence & { userId: string };
