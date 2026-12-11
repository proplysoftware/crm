import { packGet, packRevoke, packSend } from "@proply/core/appraisal/services/packs"

import { type AgencyHandlers, withActor } from "../shared"

export const packHandlers = {
  PackGet: ({ valuationId }) => withActor((actor) => packGet(actor, valuationId)),
  PackSend: (input) => withActor((actor) => packSend(actor, input)),
  PackRevoke: ({ valuationId, reason }) =>
    withActor((actor) => packRevoke(actor, valuationId, reason)),
} satisfies Pick<AgencyHandlers, "PackGet" | "PackSend" | "PackRevoke">
