import type { EventApi } from "@openbots/client/promise/api"

export interface EventDomain extends Pick<EventApi, "subscribe"> {}
