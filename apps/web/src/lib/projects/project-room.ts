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

import type { ProjectWorkspaceState } from "./workspace-state.ts";

/** Refreshes project data when the project's room reports a change by anyone. */
export function useProjectRoom(workspace: ProjectWorkspaceState) {
  const queryClient = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    const { projectId } = workspace;
    // Loading the page again shows what this person may still open.
    const reload = () => void router.invalidate();
    // A failed refresh keeps the current data until the next message or reconnect.
    const refreshProject = () =>
      void workspace.refresh().catch((error: unknown) => {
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
    const { clientId, userName: name } = workspace;
    let nodeId: string | null;
    const sharePresence = () => {
      nodeId = workspace.currentFileId;
      const presence: Presence = { clientId, name, nodeId };
      socket.send(JSON.stringify(presence));
    };
    socket.addEventListener("open", () => {
      sharePresence();
      refreshAll();
    });
    const moves = workspace.store.subscribe(() => {
      if (
        workspace.currentFileId !== nodeId &&
        socket.readyState === socket.OPEN
      )
        sharePresence();
    });
    socket.addEventListener("close", ({ code }) => {
      if (code !== ACCESS_REVOKED) return;
      socket.close();
      reload();
    });
    socket.addEventListener("message", ({ data }: MessageEvent<string>) => {
      if (data === "reviews-changed") refreshReviews();
      else if (data === "project-changed") refreshProject();
      else workspace.setPeople(JSON.parse(data) as Person[]);
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      moves.unsubscribe();
      socket.close();
    };
  }, [workspace, queryClient, router]);
}
