import microsoftSvg from "~/assets/brands/microsoft.svg?raw";

export function MicrosoftIcon(props: { class?: string }) {
  return (
    <span
      class={`inline-flex shrink-0 items-center justify-center [&>svg]:size-full ${props.class ?? "size-4"}`}
      aria-hidden="true"
      innerHTML={microsoftSvg}
    />
  );
}
