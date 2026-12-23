import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import ReconnectingWebSocket from "partysocket/ws";
import { useEffect } from "react";

import { ACCESS_REVOKED } from "#lib/editor/protocol.ts";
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
    socket.addEventListener("open", refreshAll);
    socket.addEventListener("close", ({ code }) => {
      if (code !== ACCESS_REVOKED) return;
      socket.close();
      reload();
    });
    socket.addEventListener("message", ({ data }: MessageEvent) => {
      if (data === "reviews-changed") refreshReviews();
      if (data === "project-changed") refreshProject();
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      socket.close();
    };
  }, [workspace, queryClient, router]);
}
