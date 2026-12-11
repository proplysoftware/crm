import { createHash, randomUUID } from "node:crypto"
import { Effect, Schema } from "effect"
import { PDFDocument, StandardFonts } from "pdf-lib"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { FileRequest } from "@proply/contracts/decants"
import { envelopeCommand } from "../accounting"
import {
  attachmentLimit,
  type Attachment,
  type CaseDocument,
  type DecantCase,
} from "@proply/contracts/decants"
import { Database, documents } from "@proply/db"
import { Storage } from "@proply/storage"
import { Audit, type SessionUser } from "../platform"
import { residentItem } from "./portal"
import { fail, terminal, senior, selfArranged } from "./rules"
import { atomic, byId, denied, conflict } from "./store"

const disabled = () =>
  fail("DEPENDENCY_UNAVAILABLE", "File storage is unavailable. Contact your administrator.")
const magic = {
  "application/pdf": "255044462d",
  "image/png": "89504e470d0a1a0a",
  "image/jpeg": "ffd8ff",
}
const save = Effect.fn("Decants.document")(function* (
  item: DecantCase,
  createdBy: string,
  title: string,
  category: string,
  bytes: Uint8Array,
  contentType: string,
) {
  const storage = yield* Storage
  const db = yield* Database
  if (!storage.enabled) return yield* disabled()
  if (terminal(item)) return yield* denied()
  const id = randomUUID()
  const organisationId = item.tenancy.organisationId
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const storageKey = `decants/${organisationId}/${item.id}/${item.version}/${sha256}`
  if (category === "decant_receipt" || category === "decant_evidence") {
    const prior = yield* db.query.documents
      .findFirst({
        where: {
          organisationId,
          branchId: item.branchId,
          linkedEntityId: item.id,
          category,
          sha256,
        },
      })
      .pipe(Effect.orDie)
    if (prior) {
      if (prior.createdBy !== createdBy)
        return yield* fail("IDEMPOTENCY_CONFLICT", "This evidence was already submitted.")
      return { id: prior.id }
    }
  }
  if (!(yield* storage.put(storageKey, bytes, contentType))) return yield* disabled()
  yield* db
    .insert(documents)
    .values({
      id,
      organisationId,
      branchId: item.branchId,
      createdBy,
      linkedEntityId: item.id,
      title,
      category,
      storageKey,
      sha256,
    })
    .pipe(Effect.orDie)
  yield* (yield* Audit).record({
    organisationId,
    actorUserId: createdBy,
    entityType: "decant",
    entityId: item.id,
    action: "decant.document.added",
    detail: id,
  })
  return { id }
})
export const attach = (principal: StaffActor | SessionUser, input: Attachment) =>
  atomic(
    Effect.gen(function* () {
      const staff = "branchIds" in principal
      const item = staff
        ? yield* byId(input.id, true, principal)
        : yield* residentItem(principal, input.id)
      const bytes = Buffer.from(input.base64, "base64")
      if (
        bytes.length > attachmentLimit ||
        !bytes.subarray(0, 8).toString("hex").startsWith(magic[input.mediaType]) ||
        bytes.toString("base64") !== input.base64
      )
        return yield* fail(
          "INVALID_INPUT",
          "Choose a valid PDF, PNG or JPEG within the upload limit.",
        )
      return yield* save(
        item,
        principal.userId,
        input.name,
        staff ? "decant_evidence" : "decant_receipt",
        bytes,
        input.mediaType,
      )
    }),
  ).pipe(
    Effect.provide(Storage.layer),
    Effect.mapError((error) => (error._tag === "DecantError" ? error : disabled())),
  )
const pounds = (p: bigint) =>
  "£" + (p / 100n).toString() + "." + (p % 100n).toString().padStart(2, "0")
export const renderPack = async (item: DecantCase, category: CaseDocument["category"]) => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const headings = {
    decant_agreement: "Temporary relocation agreement",
    mutual_surrender: "Deed of mutual surrender",
    loss_adjuster_pack: "Loss adjuster report",
  }
  const title = headings[category]
  let page = pdf.addPage()
  let y = page.getHeight() - 56
  const write = (value: string, size = 11) => {
    const words = value.replace(/[^\x20-\x7e£]/gu, " ").split(/\s+/)
    let line = ""
    const flush = () => {
      if (y < 55) {
        page = pdf.addPage()
        y = page.getHeight() - 56
      }
      page.drawText(line, { font, size, x: 50, y })
      y -= size + 6
      line = ""
    }
    for (const word of words) {
      for (let i = 0; i < word.length; i += 60) {
        const piece = word.slice(i, i + 60)
        if (font.widthOfTextAtSize(line + " " + piece, size) > page.getWidth() - 100) flush()
        line = line ? line + " " + piece : piece
      }
    }
    flush()
  }
  write(title, 20)
  write(item.reference + " / " + item.tenancyReference)
  write(item.address)
  write("Original term starts " + item.tenancy.startDate)
  write("Tenant parties " + item.tenancy.adultPartyIds.join(", "))
  write("Landlord " + item.tenancy.landlordPartyId)
  write("Displacement from " + (item.request?.displacementStartDate ?? "pending"))
  write("Rent reduction " + (item.request?.rentAbatementBps ?? 0) / 100 + "%")
  if (category === "decant_agreement") {
    const offer = item.offers.find((o) => o.status === "accepted")
    write(
      "The original tenancy continues without interruption. Its notice terms and deposit protection remain unchanged. Leaving temporarily does not surrender it.",
    )
    write(
      offer
        ? "Temporary licence only at " +
            offer.unit +
            " from " +
            offer.checkInDate +
            " to " +
            offer.checkoutDate +
            ". The licence ends on return."
        : "Occupiers arrange their own temporary stay.",
    )
    write(
      "The landlord will restore the home and guarantee return after the safety inspection. Minimum return notice is " +
        (item.decantType === "EmergencyTemporaryDecant" ? "48 hours." : "7 days."),
    )
    write(
      "The occupiers will cooperate with the return. Contractor utility use is reimbursable. Keep receipts for agreed meals, laundry, storage and pet boarding.",
    )
  } else if (category === "mutual_surrender") {
    write(
      "The landlord and tenants agree to surrender the original tenancy by mutual consent upon rehousing, settlement of the accounts and deposit arrangements. This draft requires review and execution as a deed by all parties.",
    )
  } else {
    write("Incident", 15)
    write(item.intake.findings)
    write("Repair references " + item.intake.maintenanceIssueIds.join(", "))
    write("Safety record " + (item.intake.complianceEventId ?? "None"))
    write("Signed agreement " + (item.agreementRef ?? "None"))
    write("Policy claim " + (item.policy?.insurerClaimRef ?? "None"))
    for (const p of item.placements)
      write(
        [
          p.unit,
          p.checkInDate,
          p.checkoutDate,
          p.bookingRef,
          pounds(p.nightlyRatePence) + " per night",
        ].join(" / "),
      )
    write("Expenses and supporting records", 15)
    for (const e of item.expenses)
      write(
        [e.incurredOn, e.category, pounds(e.amountPence), e.payer, e.receipt, e.status].join(" / "),
      )
    write("Rent credit " + pounds(item.creditPence))
    write("Insurer " + pounds(item.insurerDuePence) + " / Office float " + pounds(item.floatPence))
    for (const key of ["gas", "electric", "water"] as const) {
      const start = item.vacate?.[key],
        end = item.signOff?.[key]
      if (start != null && end != null)
        write(key + " — " + start + " to " + end + " (" + (end - start) + ")")
    }
    for (const p of item.postings)
      write(p.request.entryDate + " / " + p.request.sourceType + " / " + p.id)
  }
  return pdf.save()
}
export const prepareDocument = (actor: StaffActor, input: CaseDocument) =>
  atomic(
    Effect.gen(function* () {
      const item = yield* byId(input.id, true, actor)
      if (!item.request || !item.approvedAt)
        return yield* fail("EVIDENCE_REQUIRED", "Approve the decant before preparing documents.")
      if (
        input.category === "decant_agreement" &&
        !selfArranged(item) &&
        !item.offers.some((o) => o.status === "accepted")
      )
        return yield* fail("EVIDENCE_REQUIRED", "Confirm the stay first.")
      if (input.category === "mutual_surrender" && item.status !== "PermanentRehousing")
        return yield* denied()
      const data = yield* Effect.tryPromise({
        try: () => renderPack(item, input.category),
        catch: () => fail("INVALID_INPUT", "The PDF could not be created."),
      })
      return yield* save(
        item,
        actor.userId,
        item.reference + " " + input.category + ".pdf",
        input.category,
        data,
        "application/pdf",
      )
    }),
  )
export const generateDocument = (actor: StaffActor, input: CaseDocument) =>
  prepareDocument(actor, input).pipe(
    Effect.provide(Storage.layer),
    Effect.mapError((error) => (error._tag === "DecantError" ? error : disabled())),
  )
const read = Effect.fn("Decants.read")(function* (item: DecantCase, documentId: string) {
  const db = yield* Database
  const file = yield* db.query.documents
    .findFirst({
      where: {
        organisationId: item.tenancy.organisationId,
        branchId: item.branchId,
        linkedEntityId: item.id,
        id: documentId,
        category: {
          in: [
            "decant_receipt",
            "decant_evidence",
            "decant_agreement",
            "mutual_surrender",
            "loss_adjuster_pack",
          ],
        },
      },
    })
    .pipe(Effect.orDie)
  if (!file) return yield* denied()
  const storage = yield* Storage
  if (!storage.enabled || !storage.read) return yield* disabled()
  const bytes = yield* storage.read(file.storageKey)
  if (!bytes || createHash("sha256").update(bytes).digest("hex") !== file.sha256)
    return yield* fail("EVIDENCE_REQUIRED", "The document could not be verified.")
  const header = Buffer.from(bytes.subarray(0, 8)).toString("hex")
  const mediaType = yield* Schema.decodeUnknownEffect(
    Schema.Literals(["application/pdf", "image/png", "image/jpeg"]),
  )(Object.entries(magic).find(([, prefix]) => header.startsWith(prefix))?.[0]).pipe(
    Effect.mapError(() => fail("INVALID_INPUT", "Unsupported document.")),
  )
  return { file, mediaType, base64: Buffer.from(bytes).toString("base64") }
})
export const download = (actor: StaffActor, input: FileRequest) =>
  Effect.gen(function* () {
    const item = yield* byId(input.id, false, actor)
    const { file, mediaType, base64 } = yield* read(item, input.documentId)
    return { title: file.title, mediaType, base64 }
  }).pipe(
    Effect.provide(Storage.layer),
    Effect.mapError((error) => (error._tag === "DecantError" ? error : disabled())),
  )
export const inviteSigners = (
  actor: StaffActor,
  input: FileRequest & { expectedVersion: number },
) =>
  atomic(
    Effect.gen(function* () {
      if (!senior(actor)) return yield* denied()
      const item = yield* byId(input.id, true, actor)
      if (terminal(item) || item.version !== input.expectedVersion) return yield* conflict()
      const { file, base64 } = yield* read(item, input.documentId)
      const category = file.category
      if (category !== "mutual_surrender" && category !== "decant_agreement") return yield* denied()
      if (
        file.storageKey !==
        `decants/${actor.organisationId}/${item.id}/${item.version}/${file.sha256}`
      )
        return yield* fail("EVIDENCE_REQUIRED", "Prepare a fresh copy for the current case.")
      if (
        category === "mutual_surrender" ? item.status !== "PermanentRehousing" : !!item.agreementRef
      )
        return yield* denied()
      const { branchId, tenancy } = item
      const ids = [tenancy.landlordPartyId, ...tenancy.adultPartyIds]
      const people = yield* (yield* Database).query.parties
        .findMany({ where: { id: { in: ids }, organisationId: actor.organisationId } })
        .pipe(Effect.orDie)
      if (
        people.length !== ids.length ||
        people.some(
          (p) =>
            !p.email ||
            (p.id === tenancy.landlordPartyId
              ? p.email.toLowerCase() !== tenancy.landlordEmail
              : !tenancy.adultEmails.includes(p.email.toLowerCase())),
        )
      )
        return yield* fail(
          "EVIDENCE_REQUIRED",
          "Review the landlord and all adult contact details.",
        )
      const signers = people
        .map((p) => ({
          role: p.id === tenancy.landlordPartyId ? ("landlord" as const) : ("tenant" as const),
          name: p.displayName,
          email: p.email ?? "",
          signOrder: 1,
        }))
        .toSorted((a, b) => a.email.localeCompare(b.email))
      const key = "decant:" + file.id
      const { id } = yield* envelopeCommand(actor, {
        branchId,
        idempotencyKey: key + ":create",
        action: "create",
        draft: {
          title: file.title,
          category,
          linkedEntityId: item.id,
          routingMode: "parallel",
          pdf: base64,
          signers,
        },
      }).pipe(Effect.mapError((e) => fail("EVIDENCE_REQUIRED", e.message)))
      yield* envelopeCommand(actor, {
        branchId,
        idempotencyKey: key + ":send",
        action: "send",
        envelopeId: id,
      }).pipe(Effect.mapError((e) => fail("EVIDENCE_REQUIRED", e.message)))
      return { id }
    }),
  )
export const requestSignatures = (
  actor: StaffActor,
  input: FileRequest & { expectedVersion: number },
) =>
  inviteSigners(actor, input).pipe(
    Effect.provide(Storage.layer),
    Effect.mapError((error) => (error._tag === "DecantError" ? error : disabled())),
  )
