export function LogoMark(props: { class?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      class={["shrink-0", props.class ?? ""]}
    >
      <path d="M4 4H22L21 8H3L4 4Z" fill="currentColor" />
      <path d="M10.3 9.5H14.7L11.95 20.5H7.55L10.3 9.5Z" fill="currentColor" />
      <path
        d="M16.5 9.5H20.6L19.35 14.5H15.25L16.5 9.5Z"
        fill="currentColor"
        fill-opacity="0.42"
      />
    </svg>
  );
}

export function HomeLogo() {
  return (
    <a
      href="/"
      aria-label="Texfolia home"
      class="grid size-12 place-items-center self-center rounded-xl border border-white/15 bg-linear-to-b from-white/10 to-white/3 shadow-md inset-shadow-xs inset-shadow-white/10"
    >
      <LogoMark class="size-8" />
    </a>
  );
}
