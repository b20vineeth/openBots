import type { EventApi } from "@openbots/client/effect/api"

export interface EventDomain extends Pick<EventApi<unknown>, "subscribe"> {}
