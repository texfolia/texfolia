import { type RouteDefinition, useParams } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { createMemo, Match, Switch } from "solid-js";

import { GuestProjectView } from "~/components/project/guest-project-view";
import { loadProject } from "~/data/load-project";
import { MemberProjectView } from "~/layouts/project-layout";

export const route = {
  preload: ({ params }) => {
    if (params.projectId) void loadProject(params.projectId);
  },
} satisfies RouteDefinition;

export default function Project() {
  const params = useParams();
  const result = createMemo(() =>
    params.projectId ? loadProject(params.projectId) : undefined,
  );
  const member = () => {
    const value = result();
    return value?.kind === "member" ? value.project : undefined;
  };
  const guest = () => {
    const value = result();
    return value?.kind === "guest" ? value.project : undefined;
  };
  useHead(() => ({
    tag: "title",
    props: {
      children: `${member()?.name ?? guest()?.name ?? "Project"} | Texfolia`,
    },
  }));
  return (
    <Switch>
      <Match when={member()} keyed>
        {(project) => <MemberProjectView project={project} />}
      </Match>
      <Match when={guest()} keyed>
        {(project) => <GuestProjectView project={project} />}
      </Match>
      <Match when={result()?.kind === "collaborator-limit"}>
        <p class="p-6">The project has reached its sharing limit.</p>
      </Match>
      <Match when={result()?.kind === "unavailable"}>
        <p class="p-6">The project is unavailable.</p>
      </Match>
    </Switch>
  );
}
