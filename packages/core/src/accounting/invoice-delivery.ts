import { Effect, Schema } from "effect"
import { Email, SendInvoice } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import { and, Database, eq, invoiceLinks, isNull } from "@proply/db"
import { Ids, now } from "../platform"
import { OutboundMessaging } from "../integrations"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { FINANCE } from "./config"
import { invoice, type Invoice } from "./invoices"
import { readFile, reportPdf, storeFile } from "./pdf"
import {
  access,
  atomic,
  checkBranch,
  emit,
  fail,
  financial,
  hash,
  id,
  locked,
  missing,
  scope,
  unavailable,
  type Context,
} from "./shared"

const gbp = (n: bigint) => "GBP " + n / 100n + "." + String(n % 100n).padStart(2, "0")
const documentFor = Effect.fn(function* (ctx: Context, bill: Invoice) {
  const db = yield* Database
  const branch = yield* checkBranch(ctx)
  const agency = yield* db.query.organisations
    .findFirst({ where: { id: ctx.organisationId } })
    .pipe(Effect.orDie)
  const party = bill.partyId
    ? yield* db.query.parties
        .findFirst({ where: { organisationId: ctx.organisationId, id: bill.partyId } })
        .pipe(Effect.orDie)
    : null
  const property = bill.propertyId
    ? yield* db.query.properties
        .findFirst({ where: { ...scope(ctx), id: bill.propertyId } })
        .pipe(Effect.orDie)
    : null
  const pdf = yield* reportPdf(bill.invoiceNumber, [
    agency?.name ?? branch.name,
    branch.name,
    branch.email ?? "",
    branch.phone ?? "",
    "",
    party?.displayName ?? "",
    property?.line1 ?? "",
    "Issued " + bill.issueDate,
    "Due " + bill.dueDate,
    ...(bill.periodStartDate && bill.periodEndDate
      ? ["Period " + bill.periodStartDate + " to " + bill.periodEndDate]
      : []),
    "",
    bill.kind.replaceAll("_", " "),
    bill.description,
    "",
    "Net " + gbp(bill.totalPence - bill.vatPence),
    "VAT " + gbp(bill.vatPence),
    "Total " + gbp(bill.totalPence),
    "Outstanding at issue of this copy " + gbp(bill.balancePence),
    bill.status.replaceAll("_", " "),
  ])
  return { pdf, email: party?.email, sha256: hash(pdf) }
})
export const invoiceFile = (actor: StaffActor, branchId: string, invoiceId: string) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* access(actor, branchId)
      const bill = yield* invoice(ctx, invoiceId)
      const doc = yield* documentFor(ctx, bill)
      return {
        title: bill.invoiceNumber,
        pdf: Buffer.from(doc.pdf).toString("base64"),
        sha256: doc.sha256,
      }
    }),
  )
export const emailInvoice = (actor: StaffActor, input: typeof SendInvoice.Type) =>
  financial(actor, SendInvoice, input, "emailInvoice", (ctx) =>
    Effect.gen(function* () {
      if ((yield* OutboundMessaging).mode !== "smtp")
        return yield* unavailable("Configure email delivery before sending invoices.")
      const db = yield* Database
      const bill = yield* invoice(ctx, input.invoiceId)
      if (bill.status === "cancelled" || bill.kind === "contractor_invoice")
        return yield* locked("This invoice cannot be sent.")
      const doc = yield* documentFor(ctx, bill)
      if (!Schema.is(Email)(doc.email) || doc.email !== input.email)
        return yield* missing("Current billing contact")
      const storageKey = yield* storeFile(ctx.organisationId + "/invoices/" + bill.id, doc.pdf)
      const token = yield* (yield* Ids).token
      const time = yield* now
      const linkId = id()
      yield* db
        .update(invoiceLinks)
        .set({ revokedAt: time })
        .where(and(eq(invoiceLinks.invoiceId, bill.id), isNull(invoiceLinks.revokedAt)))
        .pipe(Effect.orDie)
      yield* db
        .insert(invoiceLinks)
        .values({
          ...scope(ctx),
          id: linkId,
          invoiceId: bill.id,
          tokenHash: hash(token),
          sha256: doc.sha256,
          storageKey,
          expiresAt: new Date(time.getTime() + FINANCE.invoiceLinkTtl),
        })
        .pipe(Effect.orDie)
      const count = yield* queueMessages([{ email: doc.email, phone: null }], ["email"], {
        organisationId: ctx.organisationId,
        template: "invoice_link",
        subject: "Invoice " + bill.invoiceNumber,
        body:
          "View your private invoice\n" +
          (yield* publicLinks).residentUrl +
          "/doc/invoice/" +
          token,
        relatedEntity: "invoice",
        relatedId: bill.id,
      })
      if (count !== 1) return yield* unavailable("Email delivery is unavailable.")
      yield* emit(ctx, "ledger", bill.id, "accounts.invoice.queued", linkId)
      return linkId
    }),
  )
export const publicInvoice = Effect.fn(function* (token: string) {
  const db = yield* Database
  const invalid = () => fail("This invoice link is no longer available.", "LINK_INACTIVE", 410)
  const link = yield* db.query.invoiceLinks
    .findFirst({ where: { tokenHash: hash(token), revokedAt: { isNull: true } } })
    .pipe(Effect.orDie)
  if (!link || link.expiresAt <= (yield* now)) return yield* invalid()
  const bill = yield* db.query.lettingInvoices
    .findFirst({ where: { ...scope(link), id: link.invoiceId, status: { ne: "cancelled" } } })
    .pipe(Effect.orDie)
  if (!bill) return yield* invalid()
  const pdf = yield* readFile(link.storageKey, link.sha256)
  return {
    title: bill.invoiceNumber,
    sha256: link.sha256,
    pdf: Buffer.from(pdf).toString("base64"),
  }
})
