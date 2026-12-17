export const commentKinds = ["comment", "suggestion"] as const;
export type CommentKind = (typeof commentKinds)[number];

export const commentStatuses = [
  "open",
  "resolved",
  "accepted",
  "rejected",
] as const;
export type CommentStatus = (typeof commentStatuses)[number];

export const maxCommentBodyLength = 8_000;
export const maxQuoteLength = 16_000;
export const maxAnchorContextLength = 120;

export type ProjectCommentItem = {
  id: string;
  threadId: string;
  authorId: string | null;
  authorName: string;
  createdByAgent: boolean;
  body: string;
  createdAt: number;
  updatedAt: number;
};

export type ProjectCommentThreadItem = {
  id: string;
  projectId: string;
  nodeId: string;
  path: string | null;
  kind: CommentKind;
  status: CommentStatus;
  quote: string | null;
  contextBefore: string | null;
  contextAfter: string | null;
  fromOffset: number | null;
  toOffset: number | null;
  startLine: number | null;
  endLine: number | null;
  suggestedText: string | null;
  authorId: string | null;
  authorName: string;
  createdByAgent: boolean;
  resolvedById: string | null;
  resolvedByName: string | null;
  resolvedAt: number | null;
  createdAt: number;
  updatedAt: number;
  comments: ProjectCommentItem[];
};
