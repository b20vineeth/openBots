export function OpenCodeLogo(props: { class?: string }) {
  return (
    <svg
      data-component="openbots-logo"
      aria-hidden="true"
      class={props.class}
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="2" y="4" width="12" height="10" rx="2" fill="currentColor" opacity="0.15" />
      <rect x="2" y="4" width="12" height="10" rx="2" stroke="currentColor" stroke-width="1.5" />
      <circle cx="5.5" cy="8.5" r="1.25" fill="currentColor" />
      <circle cx="10.5" cy="8.5" r="1.25" fill="currentColor" />
      <path d="M6 11.5H10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
      <path d="M8 1.5V4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      <circle cx="8" cy="1.5" r="1" fill="currentColor" />
    </svg>
  )
}
