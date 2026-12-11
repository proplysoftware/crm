import { Effect, Schema } from "effect"
import { PDFDocument } from "pdf-lib"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  type PackKind,
  type Source,
  type State,
  Settlement,
  Checkout,
} from "@proply/contracts/tenancy"
import { Database } from "@proply/db"
import { envelopeFile, listTenancyInvoices } from "../accounting"
import { reportPdf } from "../accounting/pdf"
import { Audit, requireRole } from "../platform"
import { signedDocuments } from "./agreements"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { scopeOf } from "./ports"
import { failure, invalid } from "./rules"
import { atomic } from "./service"
import { load, scope } from "./store"

const unavailable = () =>
  failure(
    "UNAVAILABLE",
    "Cannot verify the files for this pack. Check document storage and access.",
  )
const titles = {
  utilities: "Utilities and council tax",
  deposit_evidence: "Deposit evidence",
  prescribed_information: "Prescribed information roster",
}
const money = (p: bigint) => "£" + p / 100n + "." + (p % 100n).toString().padStart(2, "0")
interface Attachment {
  filename: string
  pdf: string
  sha256: string
}

const utilityReport = (state: State) => {
  const pack = state.utilityHandover
  if (!pack) return Effect.fail(invalid("Complete the meter and utility handover first."))
  const lines = [
    pack.address,
    "UPRN " + (pack.uprn ?? "not recorded"),
    "Vacated " + pack.vacatedAt,
    "Outgoing tenants",
    ...pack.tenants,
    "Forwarding address",
    pack.forwardingAddress,
    "Landlord " + pack.landlord,
    "Billing contact",
    pack.branch,
    pack.email ?? "",
    pack.phone ?? "",
    pack.replacementStarts
      ? "Incoming tenancy starts " + pack.replacementStarts
      : "Landlord responsible during vacancy",
    "Closing meter readings",
    ...pack.meters.flatMap((m) =>
      m["_tag"] === "reading"
        ? [
            m.utility + "  " + m.serial + "  " + (m.supplyId ?? ""),
            m.reading + " on " + m.takenOn,
            "Photo " + m.photo,
          ]
        : [m.utility + " inaccessible", m.reason],
    ),
  ]
  return Effect.succeed({ lines, data: pack, files: [] as Attachment[] })
}

const protectionReport = Effect.fn("Tenancy.protectionReport")(function* (s: Source, state: State) {
  if (!state.piDue) return yield* invalid("No updated prescribed information is due.")
  const db = yield* Database
  const payer = s.depositPayerPartyId
    ? yield* db.query.parties
        .findFirst({ where: { id: s.depositPayerPartyId, organisationId: s.organisationId } })
        .pipe(Effect.orDie)
    : null
  if (s.depositPayerPartyId && !payer) return yield* invalid("Verify the deposit payer.")
  const tenants = s.parties
    .filter((p) =>
      state.piTenantIds
        ? state.piTenantIds.includes(p.partyId)
        : !p.movedOutDate && (p.role === "tenant" || p.role === "lead_tenant"),
    )
    .map((p) => p.name)
  const data = {
    address: s.address,
    landlord: s.landlordName,
    depositPence: String(s.depositPence),
    payer: payer?.displayName ?? null,
    scheme: s.tdpScheme,
    reference: s.tdpReference,
    tenants,
    due: state.piDue,
  }
  return {
    data,
    files: [] as Attachment[],
    lines: [
      s.address,
      "Landlord " + s.landlordName,
      "Deposit " + money(s.depositPence),
      "Scheme " + (s.tdpScheme ?? "unconfirmed"),
      "Protection reference " + (s.tdpReference ?? "unconfirmed"),
      "Recorded payer " + (data.payer ?? "not recorded"),
      "Current tenants",
      ...tenants,
      "Service due " + state.piDue,
      "Include this roster with the scheme certificate and full prescribed information.",
    ],
  }
})
const evidenceReport = Effect.fn("Tenancy.evidenceReport")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
) {
  const { checkout: c, settlement: d, handover: h } = state
  if (!c || !d || !h) return yield* invalid("Record check-out and the deposit proposal first.")
  const db = yield* Database
  const events = yield* db.query.tenancyLifecycleEvents
    .findMany({ where: scope(s), orderBy: { version: "asc" } })
    .pipe(Effect.orDie)
  const bills = yield* listTenancyInvoices(actor, scopeOf(s)).pipe(Effect.mapError(unavailable))
  const files: Attachment[] = []
  let bytes = 0
  for (const document of yield* signedDocuments(s)) {
    for (const type of ["signed", "certificate"] as const) {
      const file = yield* envelopeFile(actor, s.branchId, document.id, type).pipe(
        Effect.mapError(unavailable),
      )
      bytes += Buffer.byteLength(file.pdf, "base64")
      if (bytes > C.maxAttachmentBytes)
        return yield* failure(
          "UNAVAILABLE",
          "Too many attachment bytes. Download the agreements separately.",
        )
      files.push({
        filename: document.id + "-" + type + ".pdf",
        sha256: file.sha256,
        pdf: file.pdf,
      })
    }
  }
  const ledger = bills
    .filter((b) => b.status !== "cancelled" && b.kind === "rent_demand")
    .map((b) => ({
      id: b.id,
      invoice: b.invoiceNumber,
      dueDate: b.dueDate,
      amountPence: String(b.totalPence),
      balancePence: String(b.balancePence),
    }))
  const history = events.map((e) => ({
    version: e.version,
    at: e.createdAt.toISOString(),
    event: e.topic,
  }))
  const { forwardingAddress: _address, ...inspection } = Schema.encodeSync(Checkout)(c)
  const data = {
    address: s.address,
    inventory: h.inventory,
    inspection,
    settlement: Schema.encodeSync(Settlement)(d),
    ledger,
    history,
    documents: files.map(({ filename, sha256 }) => ({ filename, sha256 })),
  }
  const lines = [
    s.address,
    "Scheme " + (s.tdpScheme ?? "unconfirmed") + " " + (s.tdpReference ?? ""),
    "Deposit " + money(s.depositPence),
    "Move-in inventory " + h.inventory,
    "Vacated " + c.vacatedAt,
    "Check-out " + (c.inspection ?? c.waiver ?? ""),
    "Inspection findings",
    ...c.defects.flatMap((i) => [
      i.room + " (" + i.liability + ")",
      "Before " + i.before,
      "After " + i.after,
      "Photo " + i.photo,
      "Age " + i.ageMonths + " months of " + i.lifeMonths + " months. Cost " + money(i.costPence),
    ]),
    ...c.keys.map((k) => "Key " + k.id + " " + k.status),
    "Proposed deductions",
    ...d.lines.flatMap((l) => [
      l.kind + " " + money(l.amountPence) + " " + l.description,
      "Evidence " + l.evidence,
      "Linked record " + (l.invoiceId ?? l.defectId ?? "external"),
      d.response?.disputed.includes(l.id) ? "Disputed" : "",
    ]),
    "Response " + (d.response?.reason ?? d.stage),
    "Case " + (d.caseReference ?? "not recorded"),
    "Decision " + (d.awardDocument ?? "not recorded"),
    "Rent demands",
    ...ledger.map(
      (i) => i.invoice + " due " + i.dueDate + " outstanding " + money(BigInt(i.balancePence)),
    ),
    "Timeline",
    ...history.map((e) => e.at + " " + e.event),
    "Attached signed files and audit certificates",
    ...files.map((f) => f.filename),
    "Check the evidence references and add external files before submission.",
  ]
  return { data, lines, files }
})

export const lifecyclePack = Effect.fn("Tenancy.pack")(function* (
  actor: StaffActor,
  input: { tenancyId: string; version: number; kind: PackKind },
) {
  yield* requireRole(actor, ["admin", "manager"])
  const { source: s, state } = yield* load(actor, input.tenancyId, false)
  if (s.version !== input.version)
    return yield* failure("STALE_VERSION", "Reload the tenancy to download current records.")
  const { kind } = input
  const report =
    kind === "utilities"
      ? yield* utilityReport(state)
      : kind === "prescribed_information"
        ? yield* protectionReport(s, state)
        : yield* evidenceReport(actor, s, state)
  const manifest = JSON.stringify(
    { kind, reference: s.reference, version: s.version, ...report.data },
    null,
    2,
  )
  const base = yield* reportPdf(titles[kind], [s.reference, "", ...report.lines]).pipe(
    Effect.mapError(unavailable),
  )
  const pdf = yield* Effect.tryPromise({
    try: async () => {
      const doc = await PDFDocument.load(base)
      await doc.attach(new TextEncoder().encode(manifest), "manifest.json", {
        mimeType: "application/json",
      })
      for (const file of report.files)
        await doc.attach(Buffer.from(file.pdf, "base64"), file.filename, {
          mimeType: "application/pdf",
        })
      return Buffer.from(await doc.save()).toString("base64")
    },
    catch: unavailable,
  })
  yield* (yield* Audit).record({
    organisationId: s.organisationId,
    actorUserId: actor.userId,
    entityType: "tenancy",
    entityId: s.tenancyId,
    action: "tenancy.pack_generated",
    detail: kind + " / " + s.version,
  })
  return { pdf, manifest }
}, atomic)
