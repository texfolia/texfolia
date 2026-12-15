import googleSvg from "~/assets/brands/google.svg?raw";

export function GoogleIcon(props: { class?: string }) {
  return (
    <span
      class={`inline-flex shrink-0 items-center justify-center [&>svg]:size-full ${props.class ?? "size-4"}`}
      aria-hidden="true"
      innerHTML={googleSvg}
    />
  );
}
