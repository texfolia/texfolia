import ReconnectingWebSocket from "partysocket/ws";
import { onMount } from "svelte";

import { projectReviews } from "#lib/review/reviews.remote.ts";

import type { ProjectWorkspaceState } from "./workspace-state.svelte.ts";

/** Refreshes project data when the project's room reports a change by anyone. */
export function followProjectRoom(workspace: ProjectWorkspaceState) {
  const { projectId } = workspace;

  // A failed refresh keeps the current data until the next message or reconnect.
  const refreshProject = () => void workspace.query.refresh().catch(() => {});
  const refreshReviews = () =>
    void projectReviews(projectId)
      .refresh()
      .catch(() => {});
  const refreshAll = () => {
    refreshProject();
    refreshReviews();
  };

  onMount(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshAll();
    };
    document.addEventListener("visibilitychange", onVisible);

    const url = new URL(
      `/api/collaboration/${projectId}/reviews`,
      window.location.href,
    );
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = workspace.collaborative
      ? new ReconnectingWebSocket(url.href)
      : null;
    socket?.addEventListener("open", refreshAll);
    socket?.addEventListener("message", ({ data }: MessageEvent) => {
      if (data === "reviews-changed") refreshReviews();
      if (data === "project-changed") refreshProject();
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      socket?.close();
    };
  });
}
