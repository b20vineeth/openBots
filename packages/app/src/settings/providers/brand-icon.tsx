import type { Component } from "solid-js"
import { Show } from "solid-js"
import { ProviderModelIcon, providerIconID, type ModelProvider } from "@/providers/models/provider-group"
import google from "./icons/google.svg"
import lmstudio from "./icons/lmstudio.svg"

// The shared sprite ships these two marks wrong for provider selection: `google` is the Gemini
// sparkle and `lmstudio` is a generic glyph. Bundle the real marks here instead of touching the
// sprite, which the UI package regenerates from a remote logo list on every build.
const BRAND_IMAGES: Partial<Record<string, string>> = {
  google,
  lmstudio,
}

/** Provider mark on its brand tile. Decorative: the row always renders the provider name too. */
export const ProviderBrandIcon: Component<{ provider: ModelProvider; class?: string }> = (props) => {
  const id = () => providerIconID(props.provider) ?? props.provider.id

  return (
    <span
      data-component="provider-brand-icon"
      data-brand={id()}
      aria-hidden="true"
      class="settings-provider-brand"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <Show
        when={BRAND_IMAGES[id()]}
        fallback={<ProviderModelIcon provider={props.provider} class="settings-provider-brand-glyph" />}
      >
        {(src) => <img src={src()} alt="" class="settings-provider-brand-glyph" />}
      </Show>
    </span>
  )
}
