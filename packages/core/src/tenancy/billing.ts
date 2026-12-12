import { LifecycleDependencies, scopeOf } from "./ports"
import type { State, Checkout } from "@proply/contracts/tenancy"
import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { RentChange } from "@proply/contracts/accounting"
import type { Source } from "@proply/contracts/tenancy"
import { Database, eq, tenancies } from "@proply/db"
import { applyRentChange, applyScheduledRentChange } from "../accounting"
import { addLondonDays as days } from "../appraisal/domain/dates"
import { failure, nextPeriod, periodStart, prorate } from "./rules"
import { digest, scope, vacateDate } from "./store"
import type { Step } from "./transitions"

export const reconcileRent = Effect.fn("Tenancy.reconcileRent")(function* (
  s: Source,
  step: Step,
  actor: StaffActor | null,
) {
  if (
    step.state.occupation ||
    step.state.permanentDecant ||
    s.serviceLevel === "let_only" ||
    step.state.stage === "holdover_possession"
  )
    return
  const renewal = step.renewedTerm
  const end = vacateDate(step.state)
  if (!renewal && end === s.vacateDate) return
  const earliest = [s.vacateDate, end, renewal?.startDate]
    .filter((v): v is string => !!v)
    .toSorted()[0]
  if (!earliest) return
  const effectiveDate = periodStart(s, earliest)
  const db = yield* Database
  const bills = yield* db.query.lettingInvoices
    .findMany({
      where: {
        ...scope(s),
        propertyId: s.propertyId,
        kind: "rent_demand",
        status: { ne: "cancelled" },
        periodEndDate: { gte: effectiveDate },
      },
      orderBy: { dueDate: "asc" },
    })
    .pipe(Effect.orDie)
  if (!bills.length) return
  const transition = [] as Array<{ from: string; through: string; rentPence: bigint }>
  for (const bill of bills) {
    const from = bill.periodStartDate
    if (!from || !bill.periodEndDate) continue
    const through = days(nextPeriod(s, from), -1)
    if (renewal && from < renewal.startDate && through >= renewal.startDate) {
      const before = days(renewal.startDate, -1)
      transition.push(
        { from, through: before, rentPence: prorate(s, from, before) },
        {
          from: renewal.startDate,
          through,
          rentPence: prorate({ ...s, rentPence: renewal.rentPence }, renewal.startDate, through),
        },
      )
    } else if (end && from <= end) {
      const last = end < through ? end : through
      transition.push({
        from,
        through: last < bill.periodEndDate ? last : bill.periodEndDate,
        rentPence: last === through ? s.rentPence : prorate(s, from, last),
      })
    }
  }
  const revisionId = digest(
    ["wf05", s.organisationId, s.tenancyId, s.version, step.topic].join("/"),
  )
  const input: RentChange = {
    ...scope(s),
    revisionId,
    caseId: s.tenancyId,
    propertyId: s.propertyId,
    effectiveDate,
    previousRentPence: s.rentPence,
    newRentPence: renewal?.rentPence ?? (end ? 0n : s.rentPence),
    transition,
    previousFeePence: 0n,
    feePence: 0n,
    previousVatPence: 0n,
    vatPence: 0n,
    reverses: null,
  }
  const result = yield* (
    actor ? applyRentChange(actor, input) : applyScheduledRentChange(input)
  ).pipe(Effect.mapError((e) => failure("ACCOUNTING_FAILED", e.message)))
  if (result.revisionId !== revisionId)
    return yield* failure("ACCOUNTING_FAILED", "Rent revision was not acknowledged.")
  const last = bills.at(-1)
  if (!s.nextRentDueDate && s.vacateDate && !step.state.checkout && last?.periodStartDate) {
    const next = nextPeriod(s, last.periodStartDate)
    if (!end || next <= end)
      yield* db
        .update(tenancies)
        .set({ nextRentDueDate: next })
        .where(eq(tenancies.id, s.tenancyId))
        .pipe(Effect.orDie)
  }
})

export const occupationCharge = Effect.fn("Tenancy.occupation")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
  c: Checkout,
) {
  const on = state.moveOut?.on
  if (!on || state.deceased || c.vacatedAt <= on) return null
  if (!c.occupationAuthority)
    return yield* failure(
      "INVALID_EVIDENCE",
      "Supply the authority for use and occupation charges after the agreed date.",
    )
  const from = days(on, 1)
  const amountPence = prorate(s, from, c.vacatedAt)
  const invoiceId =
    s.serviceLevel === "let_only" || amountPence === 0n
      ? null
      : (yield* (yield* LifecycleDependencies).createCharge(actor, {
          ...scopeOf(s),
          kind: "tenant_invoice",
          dueDate: c.vacatedAt,
          amountPence,
          inclusive: true,
          vat: "exempt",
          description:
            "Accepted strictly as mesne profits for use and occupation without prejudice to notice and possession proceedings. " +
            from +
            " to " +
            c.vacatedAt,
          idempotencyKey: digest(["wf05", s.tenancyId, "occupation", from, c.vacatedAt].join("/")),
        })).id
  return { from, through: c.vacatedAt, amountPence, invoiceId }
})
