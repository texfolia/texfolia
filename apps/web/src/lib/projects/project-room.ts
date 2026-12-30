import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import ReconnectingWebSocket from "partysocket/ws";
import { useEffect } from "react";

import {
  ACCESS_REVOKED,
  type Person,
  type Presence,
} from "#lib/editor/protocol.ts";
import { RequestError } from "#lib/request-error.ts";
import { projectReviewsQuery } from "#lib/review/reviews.functions.ts";

import { gitStatusQuery } from "./git.functions.ts";
import type { ProjectWorkspaceState } from "./workspace-state.ts";

/** Tells the project's room who has this tab open, and in which file they are. */
function sharePresence(
  socket: ReconnectingWebSocket,
  workspace: ProjectWorkspaceState,
) {
  const { clientId, userName: name } = workspace;
  let nodeId: string | null;
  const share = () => {
    nodeId = workspace.currentFileId;
    const presence: Presence = { clientId, name, nodeId };
    socket.send(JSON.stringify(presence));
  };
  socket.addEventListener("open", share);
  return workspace.store.subscribe(() => {
    if (workspace.currentFileId !== nodeId && socket.readyState === socket.OPEN)
      share();
  });
}

/**
 * Refreshes project data when the project's room reports a change by anyone.
 * A guest has no workspace, and does not take part in who is there.
 */
export function useProjectRoom(
  room: { projectId: string; refresh: () => Promise<unknown> },
  workspace?: ProjectWorkspaceState,
) {
  const queryClient = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    const { projectId } = room;
    // Loading the page again shows what this person may still open.
    const reload = () => void router.invalidate();
    // A failed refresh keeps the current data until the next message or reconnect.
    const refreshProject = () =>
      void room.refresh().catch((error: unknown) => {
        if (error instanceof RequestError && error.status === 404) reload();
      });
    const refreshReviews = () =>
      void queryClient.invalidateQueries(projectReviewsQuery(projectId));
    const refreshAll = () => {
      refreshProject();
      refreshReviews();
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") refreshAll();
    };
    document.addEventListener("visibilitychange", onVisible);

    const url = new URL(
      `/api/collaboration/${projectId}/project`,
      window.location.href,
    );
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new ReconnectingWebSocket(url.href);
    socket.addEventListener("open", refreshAll);
    const presence = workspace && sharePresence(socket, workspace);
    socket.addEventListener("close", ({ code }) => {
      if (code !== ACCESS_REVOKED) return;
      socket.close();
      reload();
    });
    socket.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      // A room that wakes up also sends every socket the state of its document.
      if (typeof data !== "string") return;
      if (data === "reviews-changed") refreshReviews();
      else if (data === "project-changed") {
        refreshProject();
        void queryClient.invalidateQueries(gitStatusQuery(projectId));
      } else workspace?.setPeople(JSON.parse(data) as Person[]);
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      presence?.unsubscribe();
      socket.close();
    };
  }, [room, workspace, queryClient, router]);
}
