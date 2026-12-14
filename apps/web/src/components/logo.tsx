/** Texfolia's mark: a serif T on a rounded tile, matching the favicon. */
export function LogoMark(props: { class?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      class={["shrink-0", props.class ?? ""]}
    >
      <rect width="32" height="32" rx="8" class="fill-foreground" />
      <text
        x="16"
        y="23"
        text-anchor="middle"
        font-family="Georgia, 'Times New Roman', serif"
        font-size="21"
        class="fill-background"
      >
        T
      </text>
    </svg>
  );
}
