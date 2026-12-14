import gitlabSvg from "~/assets/brands/gitlab.svg?raw";

export function GitLabIcon(props: { class?: string }) {
  return (
    <span
      class={`inline-flex shrink-0 items-center justify-center [&>svg]:size-full ${props.class ?? "size-4"}`}
      aria-hidden="true"
      innerHTML={gitlabSvg}
    />
  );
}
