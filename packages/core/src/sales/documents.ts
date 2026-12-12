import { checkOccupancy, occupancies } from "./occupancy"
import { createHash } from "node:crypto"
import { Effect } from "effect"
import { PDFDocument, PageSizes, StandardFonts, rgb } from "pdf-lib"
import {
  SalesError,
  type FeeTotal,
  type PropertySale,
  type SalesOffer,
  type Solicitor,
} from "@proply/contracts/sales"
import { and, Database, eq, ne, salesDeliveries, salesDocuments } from "@proply/db"
import { Ids } from "../platform"
import {
  address,
  buyerIds,
  changeListing,
  contacts,
  people,
  record,
  requireClear,
  saveSale,
  task,
  type SalesContext,
} from "./context"
import { calculateFee, fail, invalid, invalidSale } from "./domain"
import { readChain } from "./chain"

const PDF = { margin: 48, body: 11, line: 17, gap: 9, title: 20 } as const
export const renderPdf = (heading: string, section: string, lines: readonly string[]) =>
  Effect.tryPromise({
    try: async () => {
      const document = await PDFDocument.create()
      const font = await document.embedFont(StandardFonts.Helvetica)
      const bold = await document.embedFont(StandardFonts.HelveticaBold)
      const [width, height] = PageSizes.A4
      const room = width - 2 * PDF.margin
      document.setTitle(heading)
      let page = document.addPage(PageSizes.A4)
      let y = height - PDF.margin
      const draw = (text: string, size: number = PDF.body, strong = false) => {
        if (y < PDF.margin + size) {
          page = document.addPage(PageSizes.A4)
          y = height - PDF.margin
        }
        page.drawText(text, {
          x: PDF.margin,
          y,
          font: strong ? bold : font,
          size,
          color: rgb(0.08, 0.16, 0.23),
        })
        y -= size + PDF.line - PDF.body
      }
      const wrap = (line: string, strong = false) => {
        let current = ""
        for (const word of line.split(/\s+/u)) {
          if (
            current &&
            (strong ? bold : font).widthOfTextAtSize(current + " " + word, PDF.body) > room
          ) {
            draw(current, PDF.body, strong)
            current = ""
          }
          if (current) current += " "
          for (const char of word) {
            if ((strong ? bold : font).widthOfTextAtSize(current + char, PDF.body) > room) {
              draw(current, PDF.body, strong)
              current = ""
            }
            current += char
          }
        }
        if (current) draw(current, PDF.body, strong)
        y -= PDF.gap
      }
      wrap(section, true)
      draw(heading, PDF.title, true)
      y -= PDF.gap
      for (const line of lines) if (line) wrap(line)
      return Buffer.from(await document.save())
    },
    catch: () =>
      new SalesError({
        code: "PDF_RENDER_FAILED",
        message: "Could not generate this PDF. Check the document text.",
        status: 422,
        warnings: [],
      }),
  })
export const money = (pence: number, currencyCode: string) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currencyCode,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(pence / 100)
interface DocumentInput {
  offerId: string
  saleId: string | null
  kind: string
  heading: string
  version: number
  recipient: string
  lines: readonly string[]
  emails?: readonly (string | null)[]
}
export const documentFor = Effect.fn("Sales.documentFor")(function* (
  ctx: SalesContext,
  input: DocumentInput,
) {
  const db = yield* Database
  const ids = yield* Ids
  const id = yield* ids.make("salesDocument")
  const { offerId, saleId, kind, version, recipient, heading, lines } = input
  const file = yield* renderPdf(
    heading,
    `${ctx.branch.name}   /   ${recipient}   /   ${ctx.today}   /   v${version}`,
    [address(ctx.property), ...lines],
  )
  const sha256 = createHash("sha256").update(file).digest("hex")
  yield* db
    .insert(salesDocuments)
    .values({
      id,
      ...ctx.scope,
      offerId,
      saleId,
      kind,
      version,
      recipient,
      sha256,
      name: `${kind}-${recipient}-v${version}.pdf`,
      pdf: file.toString("base64"),
    })
    .pipe(Effect.orDie)
  for (const email of input.emails ?? []) {
    yield* db
      .insert(salesDeliveries)
      .values({
        id: yield* ids.make("message"),
        documentId: id,
        email,
        status: "awaiting_dispatch",
      })
      .pipe(Effect.orDie)
  }
  return id
})
const firmLine = (s?: Solicitor) =>
  s
    ? [s.firmName, s.contactName, s.address, s.phone, s.email].filter(Boolean).join(", ")
    : "Awaiting instruction"
const feeLines = (total: FeeTotal, code: string) => [
  "Net " + money(total.netPence, code),
  "VAT " + money(total.vatPence, code),
  "Total " + money(total.grossPence, code),
]
export const feeDocument = Effect.fn("Sales.feeDocument")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  kind: "invoice" | "credit" | "adjustment" | "reservation",
  chargeId: string,
  amount: FeeTotal,
  date: string,
) {
  const buyers = yield* people(ctx, buyerIds(offer))
  const vendors = yield* people(ctx, ctx.instruction.ownerPartyIds)
  const solicitor = sale.progression.vendorSolicitorContactId
  const [firm] = yield* contacts(ctx.scope.organisationId, solicitor ? [solicitor] : [])
  const reservation = kind === "reservation"
  const heading = {
    invoice: "Contracts exchanged / Fee invoice",
    adjustment: "Commission adjustment",
    credit: "Commission credit note",
    reservation: "Auction reservation fee",
  }[kind]
  yield* documentFor(ctx, {
    offerId: offer.id,
    saleId: sale.id,
    kind,
    version: sale.version,
    heading,
    recipient: reservation ? "buyer" : "vendor",
    lines: [
      "Reference " + chargeId,
      "To " + (reservation ? buyers : vendors).map((p) => p.displayName).join(", "),
      reservation ? "" : "Vendor solicitor: " + firmLine(firm),
      reservation
        ? "Auction reservation"
        : "Introduce purchaser: " + buyers.map((p) => p.displayName).join(", "),
      (kind === "credit" ? "Credit date " : "Payment due ") + date,
      ...feeLines(amount, sale.currencyCode),
    ],
  })
})
export const prepareMemorandum = Effect.fn("Sales.memorandum")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  draft: boolean,
) {
  if (
    sale.status !== "in_progress" &&
    !(sale.status === "exchanged" && sale.progression.memorandumRevisionRequired)
  )
    return yield* invalidSale()
  const p = sale.progression
  const firms = yield* contacts(
    ctx.scope.organisationId,
    [p.vendorSolicitorContactId, p.buyerSolicitorContactId].filter((id) => id !== null),
  )
  const vendorFirm = firms.find((f) => f.id === p.vendorSolicitorContactId)
  const buyerFirm = firms.find((f) => f.id === p.buyerSolicitorContactId)
  if (!draft && (!vendorFirm || !buyerFirm))
    return yield* fail(
      "SOLICITORS_REQUIRED",
      "Instruct both solicitors before issuing the memorandum.",
      412,
    )
  if (!draft && p.tenure === "unknown")
    return yield* fail("TENURE_REQUIRED", "Confirm property tenure first.", 412)
  const checks = draft ? [] : yield* requireClear(ctx, offer)
  const tenancies = draft ? yield* occupancies(ctx) : yield* checkOccupancy(ctx, p, true)
  const vendors = yield* people(ctx, ctx.instruction.ownerPartyIds)
  const buyers = yield* people(ctx, buyerIds(offer))
  if (!vendors.length) return yield* invalid("A vendor is required.")
  const chain = yield* readChain(ctx, sale)
  const version = draft ? sale.version : p.memorandumVersion + 1
  const names =
    "Vendor: " +
    vendors.map((v) => v.displayName).join(", ") +
    " / Buyer: " +
    buyers.map((b) => b.displayName).join(", ")
  const common = [
    draft ? "DRAFT - Not for dispatch" : "Subject to contract",
    names,
    "UPRN: " + (ctx.property.uprn ?? "Not recorded"),
    "Tenure: " + p.tenure.replaceAll("_", " "),
    "Price: " + money(sale.agreedPricePence, sale.currencyCode),
    "Conditions: " + (p.saleConditions ?? "None recorded"),
    "Inclusions: " + (p.inclusions ?? "To be agreed"),
    "Target completion: " + (p.targetCompletionDate ?? "To be agreed"),
    "Vendor solicitor: " + firmLine(vendorFirm),
    "Buyer solicitor: " + firmLine(buyerFirm),
    p.conflictWaiverReason
      ? "Both parties have instructed the same firm. A conflict waiver is on record."
      : "",
    ...(p.vacantPossessionRequired
      ? ["Vacant possession required."]
      : [
          ...tenancies.map(
            (t) =>
              "Tenant in situ. Rent " +
              money(t.rentPence, "GBP") +
              " (" +
              t.frequency +
              "). Deposit " +
              (t.depositReference ?? "Unconfirmed"),
          ),
          "CP12 " +
            (p.cp12Status ?? "Unconfirmed") +
            ", EICR " +
            (p.eicrStatus ?? "Unconfirmed") +
            ", EPC " +
            (p.epcStatus ?? "Unconfirmed"),
        ]),
  ]
  const chainSummary = `Chain: ${chain.filter((l) => l.position < 0).length} below, ${chain.filter((l) => l.position > 0).length} above.`
  const fees = [
    "Agency commission payable on completion",
    ...feeLines(calculateFee(sale.agreedPricePence, p.fee), sale.currencyCode),
  ]
  const packs = [
    {
      recipient: "vendor",
      emails: vendors.map((v) => v.email),
      lines: [
        "Please check these terms with your solicitor.",
        "Funding: " + offer.terms.fundingType.replaceAll("_", " "),
        ...fees,
      ],
    },
    {
      recipient: "vendor_solicitor",
      emails: [vendorFirm?.email ?? null],
      lines: [
        "Please confirm your undertaking to remit the agency fee on completion.",
        ...fees,
        chainSummary,
        "Owner checks cleared: " +
          (ctx.instruction.ownerComplianceClearedAt?.toISOString() ?? "See instruction record"),
        p.managingAgent ? "Managing agent: " + p.managingAgent : "",
      ],
    },
    {
      recipient: "buyer",
      emails: buyers.map((b) => b.email),
      lines: ["Instruct your solicitor, arrange your survey and confirm funding."],
    },
    {
      recipient: "buyer_solicitor",
      emails: [buyerFirm?.email ?? null],
      lines: [
        chainSummary,
        "Council tax band: " + (ctx.material.councilTaxBand ?? "Not recorded"),
        ctx.material.leaseYearsRemaining
          ? `Lease term: ${ctx.material.leaseYearsRemaining} years`
          : "",
        "Buyer check references: " + checks.map((c) => c.id).join(", "),
      ],
    },
  ]
  for (const pack of packs)
    yield* documentFor(ctx, {
      offerId: offer.id,
      saleId: sale.id,
      kind: draft ? "memorandum_draft" : "memorandum",
      version,
      heading: draft
        ? "Draft memorandum of sale"
        : version > 1
          ? "Amended memorandum of sale"
          : "Memorandum of sale",
      recipient: pack.recipient,
      lines: [...common, ...pack.lines],
      emails: draft ? [] : pack.emails,
    })
  if (draft) yield* saveSale(sale)
  else {
    yield* task(
      ctx,
      sale.id,
      `Dispatch memorandum v${version} and record each delivery reference`,
      false,
    )
    yield* saveSale({
      ...sale,
      progression: {
        ...p,
        tenancies,
        memorandumVersion: version,
        memorandumSentAt: null,
        memorandumRevisionRequired: false,
      },
    })
  }
  yield* record(
    ctx,
    "sale",
    sale.id,
    draft ? "sales.memorandum.drafted" : "sales.memorandum.prepared",
    String(version),
  )
})
export const confirmDelivery = Effect.fn("Sales.confirmDelivery")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  deliveryId: string,
  reference: string,
  smtp = false,
) {
  const db = yield* Database
  const p = sale.progression
  if (p.memorandumRevisionRequired || !["in_progress", "exchanged"].includes(sale.status))
    return yield* invalidSale()
  const filters = and(
    eq(salesDocuments.saleId, sale.id),
    eq(salesDocuments.kind, "memorandum"),
    eq(salesDocuments.version, p.memorandumVersion),
  )
  const pending = yield* db
    .select({ id: salesDeliveries.id, status: salesDeliveries.status })
    .from(salesDeliveries)
    .innerJoin(salesDocuments, eq(salesDocuments.id, salesDeliveries.documentId))
    .where(and(filters, ne(salesDeliveries.status, "dispatched")))
    .pipe(Effect.orDie)
  if (
    !pending.some(
      (d) =>
        d.id === deliveryId &&
        (smtp ? d.status === "sending" : ["awaiting_dispatch", "review"].includes(d.status)),
    )
  )
    return yield* invalid("This delivery is not pending for the current memorandum.")
  yield* db
    .update(salesDeliveries)
    .set({ status: "dispatched", reference, deliveredAt: ctx.at })
    .where(eq(salesDeliveries.id, deliveryId))
    .pipe(Effect.orDie)
  yield* record(
    ctx,
    "sale",
    sale.id,
    "sales.document.dispatched",
    JSON.stringify({ deliveryId, reference }),
  )
  if (pending.length === 1) {
    yield* saveSale({ ...sale, progression: { ...p, memorandumSentAt: ctx.at.toISOString() } })
    if (ctx.listing.status === "under_offer" || ctx.listing.status === "under_offer_marketing")
      yield* changeListing(ctx, "sold_stc")
    yield* record(ctx, "sale", sale.id, "sales.memorandum.sent", String(p.memorandumVersion))
  }
})
