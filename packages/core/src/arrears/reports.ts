import { Effect } from "effect"
import { PDFDocument } from "pdf-lib"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"
import { VaultLive, readFile, reportPdf } from "../accounting/pdf"
import { now } from "../platform"
import { money, printableLetter } from "./delivery"
import { readPosition } from "./position"
import { getArrearsCase } from "./queries"
import {
  blocked,
  checkAccounts,
  event,
  findCase,
  lockCase,
  scope,
  sourceError,
  transaction,
} from "./store"

export const letterPdf = (actor: StaffActor, id: string, messageId: string, when?: Date) =>
  transaction(
    Effect.gen(function* () {
      const row = yield* findCase(actor, id)
      const account = yield* lockCase(id, row)
      const review = yield* readPosition(account, when ?? (yield* now), true)
      const letter = yield* printableLetter(review, messageId)
      const bytes = yield* reportPdf(letter.subject, letter.body.split("\n")).pipe(
        Effect.mapError(sourceError),
      )
      yield* event(account, id, actor.userId, "arrears.letter.downloaded", messageId)
      return bytes
    }),
  )

const evidenceFile = Effect.fn("Arrears.evidenceFile")(function* (
  actor: StaffActor,
  branchId: string,
  tenancyId: string,
  id: string,
) {
  const db = yield* Database
  const ctx = { organisationId: actor.organisationId, branchId }
  const file = yield* db.query.documents
    .findFirst({ where: { ...ctx, id, linkedEntityId: tenancyId } })
    .pipe(Effect.orDie)
  if (!file) return yield* blocked("Use a document linked to this tenancy and branch.")
  const signature = yield* db.query.esignEnvelopes
    .findFirst({ where: { ...ctx, documentId: file.id } })
    .pipe(Effect.orDie)
  if (signature && signature.status !== "completed")
    return yield* blocked("The referenced document has not been signed.")
  const digest = signature ? signature.postSignSha256 : file.sha256
  const bytes = yield* readFile(signature ? signature.signedKey : file.storageKey, digest).pipe(
    Effect.mapError(() =>
      blocked("Could not verify a referenced file. Check storage and document integrity."),
    ),
  )
  return { title: file.title, digest, bytes }
})
const buildPack = Effect.fn("Arrears.claimPack")(function* (
  actor: StaffActor,
  id: string,
  when?: Date,
) {
  yield* checkAccounts(actor)
  const at = when ?? (yield* now)
  const d = yield* getArrearsCase(actor, id, at)
  const { summary: s, state, policy } = d
  if (!policy.rgi)
    return yield* blocked("Record the rent guarantee policy before exporting a claim.")
  const documents = yield* Effect.forEach(
    [
      ...new Set(
        policy.evidence
          .filter((x) => x.startsWith("document:"))
          .map((x) => x.slice("document:".length)),
      ),
    ],
    (key) => evidenceFile(actor, s.branchId, s.tenancyId, key),
  )
  const lines = [
    at.toISOString(),
    s.reference,
    s.address,
    "Policy " + policy.rgi.policyNumber + " expires " + policy.rgi.expires,
    "Notify by " + (state.rgiDeadline ?? "unconfirmed"),
    "Notified " + (state.notifiedOn ?? "unconfirmed") + "  " + (state.insurerReference ?? ""),
    "Claim " + (state.claimReference ?? "awaiting reference"),
    "Rent overdue " + money(s.principalPence) + "   Indemnity " + money(d.indemnifiedPence),
    "",
    "Evidence references",
    ...policy.evidence,
    ...documents.map(
      (doc, i) => "Attachment " + (i + 1) + "  " + doc.title + "  SHA256 " + doc.digest,
    ),
    "",
    "Rent demands and receipts",
    ...d.demands.flatMap((item) => [
      item.dueDate +
        "  " +
        item.invoiceNumber +
        "  " +
        money(item.totalPence) +
        "  Unpaid " +
        money(item.balancePence) +
        (item.excludeFromArrears ? "  Excluded" : ""),
      ...item.allocations.map(
        (a) =>
          "  " +
          a.paymentDate +
          "  " +
          money(a.amountPence) +
          "  " +
          (a.reversed ? "Reversed " : "Allocated ") +
          a.id,
      ),
    ]),
    "",
    "Repayment plans",
    ...state.plans.flatMap((plan) => [
      plan.approvedOn + "  " + plan.approval + "  " + plan.status,
      ...plan.instalments.map(
        (x) =>
          x.dueDate +
          "  Rent " +
          money(x.ongoingRentPence) +
          "  Repayment " +
          money(x.arrearsPence),
      ),
    ]),
    "",
    "Correspondence with evidence",
    ...d.deliveries
      .filter((x) => x.status === "sent" || x.status === "posted")
      .flatMap((x) => [
        x.createdAt + "  " + x.channel + "  " + x.subject,
        "Receipt " + x.receipt,
        ...x.body.split("\n"),
        "",
      ]),
    "",
    "Ledger postings",
    ...d.postings.map((p) => p.kind + " " + money(p.amountPence) + "  " + p.journalId),
  ]
  const report = yield* reportPdf("Rent guarantee claim record", lines).pipe(
    Effect.mapError(sourceError),
  )
  const pack = documents.length
    ? yield* Effect.tryPromise({
        try: async () => {
          const pdf = await PDFDocument.load(report)
          for (const [i, doc] of documents.entries())
            await pdf.attach(doc.bytes, "evidence-" + (i + 1) + ".pdf", {
              mimeType: "application/pdf",
              description: doc.title,
            })
          return pdf.save()
        },
        catch: sourceError,
      })
    : report
  yield* event(
    scope({ organisationId: actor.organisationId, branchId: s.branchId }),
    id,
    actor.userId,
    "rgi.pack.downloaded",
    policy.rgi.policyNumber,
  )
  return pack
})
export const claimPack = (actor: StaffActor, id: string, when?: Date) =>
  buildPack(actor, id, when).pipe(Effect.provide(VaultLive))
