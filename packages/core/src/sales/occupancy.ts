import { Effect } from "effect"
import { Occupancies, type Progression } from "@proply/contracts/sales"
import { Database, tenancies, eq, and, inArray, isNull } from "@proply/db"
import { stored, type SalesContext } from "./context"
import { fail } from "./domain"

export const occupancies = Effect.fn("Sales.occupancies")(function* (ctx: SalesContext) {
  const db = yield* Database
  const rows = yield* db
    .select()
    .from(tenancies)
    .where(
      and(
        eq(tenancies.organisationId, ctx.scope.organisationId),
        eq(tenancies.propertyId, ctx.property.id),
        inArray(tenancies.status, ["active", "ending"]),
        isNull(tenancies.archivedAt),
      ),
    )
    .orderBy(tenancies.id)
    .for("share")
    .pipe(Effect.orDie)
  if (rows.some((t) => t.branchId !== ctx.scope.branchId))
    return yield* fail(
      "TENANCY_SCOPE",
      "Check the tenancy and property branches before proceeding.",
      412,
    )
  return yield* stored(
    Occupancies,
    "tenancies",
    ctx.property.id,
    rows.map((t) => ({
      tenancyId: t.id,
      rentPence: Number(t.rentPence),
      frequency: t.rentFrequencyCount + " " + t.rentFrequencyUnit,
      depositReference: t.depositPence === 0n ? "No deposit" : t.tdpReference,
      noticeServedDate: t.noticeServedDate,
      endsAt: t.vacateDate ?? t.endDate,
    })),
  )
})
export const checkOccupancy = Effect.fn("Sales.checkOccupancy")(function* (
  ctx: SalesContext,
  p: Progression,
  issuing = false,
) {
  const current = yield* occupancies(ctx)
  if (!p.vacantPossessionRequired) {
    if (
      !current.length ||
      current.some((t) => !t.depositReference) ||
      !p.epcStatus ||
      !p.eicrStatus ||
      !p.cp12Status
    )
      return yield* fail(
        "TENANCY_COMPLIANCE_REQUIRED",
        "Confirm active tenancies, deposit references and CP12, EICR and EPC status.",
        412,
      )
    if (!issuing && JSON.stringify(p.tenancies) !== JSON.stringify(current))
      return yield* fail(
        "TENANCY_CHANGED",
        "The tenancy has changed. Prepare and dispatch an amended memorandum.",
        412,
      )
  }
  return current
})
export const possessionAtRisk = (
  rows: typeof Occupancies.Type,
  today: string,
  completion: string,
) =>
  rows.some(
    (t) =>
      !t.noticeServedDate ||
      t.noticeServedDate > today ||
      !t.endsAt ||
      t.endsAt < t.noticeServedDate ||
      t.endsAt >= completion,
  )
