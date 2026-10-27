import { BrandLockup } from "@openbots/ui/brand"
import "./wordmark.css"

export function NewSessionWordmark() {
  return (
    <div
      data-component="new-session-wordmark"
      aria-hidden="true"
      class="pointer-events-none mx-auto w-full max-w-[720px]"
    >
      <div data-slot="wordmark-reveal" class="relative mx-auto flex w-4/5 justify-center">
        <BrandLockup variant="icon" imageClass="size-40 opacity-[0.16]" />
        <BrandLockup variant="icon" imageClass="wordmark-shimmer absolute inset-0 size-40 mx-auto" />
      </div>
    </div>
  )
}
