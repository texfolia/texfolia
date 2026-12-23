/** Who a connection belongs to, which decides what it may do. */
export type CollaborationIdentity = {
  userId: string | null;
  shareToken: string | null;
};

/** Carries the identity from the request handler to the room it authorized. */
export const IDENTITY_HEADER = "X-Collaboration-Identity";
