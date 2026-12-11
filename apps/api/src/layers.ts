import { Layer } from "effect"

import { IntegrationsLive } from "@proply/core/integrations"
import { RentReviewBillingLive } from "@proply/core/rent-increases"
import { PlatformLive } from "@proply/core/platform"
import { EventBus } from "@proply/core/realtime"
import { DatabaseLive } from "@proply/db"

import { SessionsLive } from "./session"

const InfraLive = Layer.mergeAll(DatabaseLive, EventBus.layer)

export const ServicesLive = Layer.mergeAll(PlatformLive, SessionsLive, RentReviewBillingLive).pipe(
  Layer.provideMerge(IntegrationsLive),
  Layer.provideMerge(InfraLive),
)
