import { Layer } from "effect"

import { Audit } from "./audit"
import { Ids } from "./ids"
import { Outbox } from "./outbox"
import { References } from "./references"
import { Memberships } from "./session"
import { Tasks } from "./tasks"
import { Transaction } from "./transaction"

export * from "./audit"
export * from "./config"
export * from "./ids"
export * from "./outbox"
export * from "./policy"
export * from "./references"
export * from "./session"
export * from "./stored"
export * from "./tasks"
export * from "./time"
export * from "./transaction"

const WithIds = Layer.mergeAll(Outbox.layer, Audit.layer).pipe(Layer.provideMerge(Ids.layer))

export const PlatformLive = Layer.mergeAll(
  Tasks.layer,
  References.layer,
  Transaction.layer,
  Memberships.layer,
).pipe(Layer.provideMerge(WithIds))
