import { Effect } from "effect"
import {
  ChainDetails,
  SALES,
  type Command,
  type PropertySale,
  type ChainMember,
} from "@proply/contracts/sales"
import { Database, eq, and, ne, saleChainMembers } from "@proply/db"
import { Ids } from "../platform"
import { address, contacts, record, saveSale, stored, task, type SalesContext } from "./context"
import { countMilestones, fail, invalid, invalidSale, orderChain, progress } from "./domain"

export const readChain = Effect.fn("Sales.chain")(function* (
  ctx: SalesContext,
  sale: PropertySale,
) {
  const db = yield* Database
  const rows = yield* db.query.saleChainMembers
    .findMany({ where: { saleId: sale.id }, orderBy: { position: "asc" } })
    .pipe(Effect.orDie)
  if (!rows.some((r) => r.isSubjectAnchor))
    return yield* fail("MISSING_ANCHOR", "The sale has no subject property.", 503)
  const chain: ChainMember[] = []
  for (const row of rows) {
    const base = { id: row.id, position: row.position, isSubjectAnchor: row.isSubjectAnchor }
    if (row.isSubjectAnchor) {
      const p = sale.progression
      const firms = yield* contacts(
        sale.organisationId,
        [p.vendorSolicitorContactId, p.buyerSolicitorContactId].filter((x) => x !== null),
      )
      chain.push({
        ...base,
        propertyAddress: address(ctx.property),
        agreedPricePence: sale.agreedPricePence,
        currencyCode: sale.currencyCode,
        memberStatus: sale.status,
        sellingAgencyName: ctx.branch.name,
        sellingAgencyPhone: ctx.branch.phone,
        sellingAgencyEmail: ctx.branch.email,
        solicitor: firms.map((f) => f.firmName).join(", ") || null,
        draftContractIssuedAt: p.draftContractIssuedAt ?? null,
        surveyCompletedAt: p.surveyCompletedAt ?? null,
        surveyWaivedAt: p.surveyWaivedAt ?? null,
        mortgageOfferReceivedAt: p.mortgageOfferReceivedAt ?? null,
        cashConfirmed: p.mortgageMilestoneStatus === "not_applicable_cash",
        localSearchesCompletedAt: p.localSearchesCompletedAt ?? null,
        contractsExchangedAt: sale.contractsExchangedAt,
        completedAt: sale.completedAt,
        completedCount: progress(sale).completedCount,
      })
    } else {
      const details = yield* stored(ChainDetails, "sale_chain_members", row.id, row.details)
      chain.push({ ...base, ...details, completedCount: countMilestones(details) })
    }
  }
  return chain
})

type Change = Command<
  "upsertChainMember" | "removeChainMember" | "reorderChain" | "ingestChainUpdate"
>
const protectedAnchor = () =>
  fail("CHAIN_ANCHOR_PROTECTED", "The subject property cannot be moved, edited or removed.")
export const changeChain = Effect.fn("Sales.changeChain")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  c: Change,
) {
  if (sale.status !== "in_progress" && sale.status !== "exchanged") return yield* invalidSale()
  const db = yield* Database
  const ids = yield* Ids
  const members = yield* readChain(ctx, sale)
  const anchor = members.find((m) => m.isSubjectAnchor)
  let links = members.filter((m) => !m.isSubjectAnchor)
  let lower = links.filter((m) => m.position < 0).map((m) => m.id)
  let upper = links.filter((m) => m.position > 0).map((m) => m.id)
  if (c["_tag"] === "reorderChain") {
    if ([...c.lowerChainIds, ...c.upperChainIds].some((id) => id === anchor?.id))
      return yield* protectedAnchor()
    lower = [...c.lowerChainIds]
    upper = [...c.upperChainIds]
  } else {
    const memberId =
      c["_tag"] === "ingestChainUpdate"
        ? links.find((m) => m.externalChainId === c.externalChainId)?.id
        : c.memberId
    if (memberId && memberId === anchor?.id) return yield* protectedAnchor()
    const current = links.find((m) => m.id === memberId)
    if ((memberId || c["_tag"] === "ingestChainUpdate") && !current)
      return yield* invalid("Choose an existing chain member.")
    if (c["_tag"] === "removeChainMember") {
      links = links.filter((m) => m.id !== memberId)
      lower = lower.filter((id) => id !== memberId)
      upper = upper.filter((id) => id !== memberId)
    } else {
      const details = {
        ...c.member,
        externalChainId:
          c["_tag"] === "ingestChainUpdate"
            ? c.externalChainId
            : (c.member.externalChainId ?? null),
      }
      if (
        details.externalChainId &&
        links.some((m) => m.id !== memberId && m.externalChainId === details.externalChainId)
      )
        return yield* fail("DUPLICATE_EXTERNAL_LINK", "That external link is already connected.")
      if (!current && links.length >= SALES.maxLinks)
        return yield* invalid("This chain has reached its limit.")
      const id = current?.id ?? (yield* ids.make("chainMember"))
      if (!current) {
        if (c["_tag"] !== "upsertChainMember" || !c.direction)
          return yield* invalid("Choose upper or lower chain.")
        if (c.direction === "lower") lower.unshift(id)
        else upper.push(id)
      }
      links = [
        ...links.filter((m) => m.id !== memberId),
        {
          ...details,
          id,
          isSubjectAnchor: false,
          position: current?.position ?? 1,
          completedCount: countMilestones(details),
        },
      ]
      if (c["_tag"] === "ingestChainUpdate" && c.delayReason) {
        yield* task(ctx, sale.id, "Investigate chain delay: " + c.delayReason)
        yield* record(ctx, "sale", sale.id, "sales.chain.delay_detected", c.delayReason)
      }
    }
  }
  const order = orderChain(links, lower, upper)
  if (!order) return yield* invalid("Include every external link exactly once.")
  const rows = []
  for (const item of order) {
    const link = links.find((m) => m.id === item.id)
    if (!link) return yield* invalid("Chain member not found.")
    const details = yield* stored(ChainDetails, "sale_chain_members", link.id, link)
    if (
      Math.abs(item.position) === 1 &&
      link.memberStatus === "fallen_through" &&
      !members.some(
        (m) =>
          m.id === item.id && m.memberStatus === "fallen_through" && m.position === item.position,
      )
    ) {
      yield* task(ctx, sale.id, "Replace the broken chain link at " + link.propertyAddress)
      yield* record(ctx, "sale", sale.id, "sales.chain.broken", link.propertyAddress)
    }
    rows.push({
      ...item,
      saleId: sale.id,
      isSubjectAnchor: false,
      details,
      externalChainId: link.externalChainId,
    })
  }
  yield* db
    .delete(saleChainMembers)
    .where(and(eq(saleChainMembers.saleId, sale.id), ne(saleChainMembers.position, 0)))
    .pipe(Effect.orDie)
  if (rows.length) yield* db.insert(saleChainMembers).values(rows).pipe(Effect.orDie)
  yield* saveSale(sale)
  yield* record(ctx, "sale", sale.id, "sales.chain.updated", JSON.stringify(c))
})
