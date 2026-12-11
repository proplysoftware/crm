import { Layer } from "effect"

import { IntegrationsLive } from "@proply/core/integrations"
import { PlatformLive } from "@proply/core/platform"
import { EventBus } from "@proply/core/realtime"
import { DatabaseLive } from "@proply/db"

import { SessionsLive } from "./session"

const InfraLive = Layer.mergeAll(DatabaseLive, EventBus.layer)

export const ServicesLive = Layer.mergeAll(PlatformLive, SessionsLive).pipe(
  Layer.provideMerge(IntegrationsLive),
  Layer.provideMerge(InfraLive),
)
