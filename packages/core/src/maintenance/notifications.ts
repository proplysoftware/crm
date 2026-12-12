import { Effect } from "effect"
import type { Issue, Message } from "@proply/contracts/maintenance"
import { Database } from "@proply/db"
import { queueMessages } from "../appraisal/services/messages"
import { currentOccupiers } from "./registry"
import type { Scope } from "./store"

export const notifyChanges = Effect.fn("Repair.notify")(function* (
  s: Scope,
  i: Issue,
  messages: readonly Message[],
) {
  const db = yield* Database
  const active = yield* currentOccupiers(s, i.target, i.target.terms.tenancyId)
  for (const m of messages) {
    const ids =
      m.audience === "tenant_visible"
        ? i.target.blockId
          ? []
          : i.target.terms.occupiers.filter((id) => active.includes(id))
        : m.audience === "landlord_visible" && i.target.terms.landlordId
          ? [i.target.terms.landlordId]
          : m.audience === "contractor_visible" && m.contractorId
            ? [m.contractorId]
            : []
    if (!ids.length) continue
    const recipients = yield* db.query.parties
      .findMany({
        where: { organisationId: s.organisationId, id: { in: [...ids] } },
        columns: { email: true, phone: true },
      })
      .pipe(Effect.orDie)
    yield* queueMessages(recipients, ["email"], {
      organisationId: s.organisationId,
      template: "maintenance_update",
      subject: "Repair " + i.reference,
      body: m.body,
      relatedEntity: "maintenance",
      relatedId: i.id,
    })
  }
})
