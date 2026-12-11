import { Layer } from "effect"

import { DecantSurrenderLive } from "@proply/core/decants"
import { IntegrationsLive } from "@proply/core/integrations"
import { RentReviewBillingLive } from "@proply/core/rent-increases"
import { VaultLive } from "@proply/core/accounting"
import { PlatformLive } from "@proply/core/platform"
import { EventBus } from "@proply/core/realtime"
import { DatabaseLive } from "@proply/db"

import { SessionsLive } from "./session"

const InfraLive = Layer.mergeAll(DatabaseLive, EventBus.layer, VaultLive)

export const ServicesLive = Layer.mergeAll(
  PlatformLive,
  SessionsLive,
  RentReviewBillingLive,
  DecantSurrenderLive,
).pipe(Layer.provideMerge(IntegrationsLive), Layer.provideMerge(InfraLive))
