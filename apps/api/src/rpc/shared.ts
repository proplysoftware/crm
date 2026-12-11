import { Effect } from "effect"
import type { RpcGroup } from "effect/rpc"

import {
  type AgencyAppraisalRpcs,
  CurrentActor,
  type PublicAppraisalRpcs,
  type StaffActor,
} from "@proply/contracts/appraisal"

export type AgencyHandlers = RpcGroup.HandlersFrom<RpcGroup.Rpcs<typeof AgencyAppraisalRpcs>>
export type PublicHandlers = RpcGroup.HandlersFrom<RpcGroup.Rpcs<typeof PublicAppraisalRpcs>>

export const withActor = <A, E, R>(
  run: (actor: StaffActor) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | CurrentActor> => Effect.flatMap(Effect.service(CurrentActor), run)
