import githubSvg from "~/assets/brands/github.svg?raw";

export function GitHubIcon(props: { class?: string }) {
  return (
    <span
      class={`inline-flex shrink-0 items-center justify-center [&>svg]:size-full ${props.class ?? "size-4"}`}
      aria-hidden="true"
      innerHTML={githubSvg}
    />
  );
}
