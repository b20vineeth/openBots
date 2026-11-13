import { render } from "solid-js/web"
import { VisualizationPanel, type VisualizationInput } from "./visualization"

/**
 * Mounts one visualization into a markdown code block. The caller owns the host element and the
 * returned disposer, so a re-render or an unmount tears the renderer and its listeners down.
 */
export function mountVisualization(host: HTMLElement, input: VisualizationInput) {
  return render(() => <VisualizationPanel input={input} />, host)
}
