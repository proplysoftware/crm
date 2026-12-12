import { Effect, Schema } from "effect"
import { PDFDocument, StandardFonts } from "pdf-lib"
import type { StaffActor } from "@proply/contracts/appraisal"
import { FILE_LIMIT, FileUpload } from "@proply/contracts/compliance"
import { complianceDocuments, Database } from "@proply/db"
import { getMaintenanceCompletion } from "../maintenance"
import { document } from "../maintenance/store"
import { Ids } from "../platform"
import { COMPLIANCE_CONFIG as C } from "./config"
import {
  type Case,
  attemptsOf,
  authorisedCase,
  getEvent,
  invalid,
  missing,
  workOf,
} from "./repository"
import { digest } from "./writes"

const fileMatches = (file: FileUpload, bytes: Buffer) => {
  if (
    bytes.length === 0 ||
    bytes.length > FILE_LIMIT ||
    bytes.toString("base64") !== file.base64 ||
    /[\\/\p{Cc}]/u.test(file.name)
  )
    return false
  switch (file.mediaType) {
    case "application/pdf":
      return (
        /\.pdf$/i.test(file.name) &&
        bytes.subarray(0, 5).toString() === "%PDF-" &&
        bytes.subarray(-1024).includes("%%EOF")
      )
    case "image/jpeg":
      return (
        /\.jpe?g$/i.test(file.name) &&
        bytes.readUInt8(0) === 255 &&
        bytes[1] === 216 &&
        bytes[2] === 255 &&
        bytes.at(-2) === 255 &&
        bytes.at(-1) === 217
      )
    case "image/png":
      return (
        /\.png$/i.test(file.name) &&
        bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
        bytes.subarray(-8, -4).toString() === "IEND"
      )
  }
}

export const storeFile = Effect.fn("Compliance.storeFile")(function* (
  eventId: string,
  file: FileUpload,
) {
  const db = yield* Database
  const ids = yield* Ids
  const contents = Buffer.from(file.base64, "base64")
  if (!fileMatches(file, contents))
    return yield* invalid("Choose a valid PDF, JPEG or PNG file of up to 30 MB.")
  if (file.mediaType === "application/pdf") {
    const readable = yield* Effect.tryPromise(async () => {
      const report = await PDFDocument.load(contents, {
        updateMetadata: false,
        throwOnInvalidObject: true,
      })
      return report.getPageCount() > 0
    }).pipe(Effect.catch(() => Effect.succeed(false)))
    if (!readable)
      return yield* invalid("Choose a readable, unencrypted PDF with at least one page.")
  }
  const hash = digest(contents)
  const id = yield* ids.make("complianceFile")
  const saved = yield* db
    .insert(complianceDocuments)
    .values({ id, eventId, name: file.name, mediaType: file.mediaType, contents, digest: hash })
    .onConflictDoNothing()
    .returning({ id: complianceDocuments.id })
    .pipe(Effect.orDie)
  if (!saved.length)
    return yield* invalid("This evidence has already been submitted for this cycle.")
  return id
})

export const readFile = Effect.fn("Compliance.readFile")(function* (
  eventId: string,
  documentId: string,
) {
  const db = yield* Database
  const file = yield* db.query.complianceDocuments
    .findFirst({ where: { id: documentId, eventId } })
    .pipe(Effect.orDie)
  if (!file) return yield* missing("compliance_document", documentId)
  if (digest(file.contents) !== file.digest)
    return yield* invalid("Stored evidence integrity check failed.")
  return yield* Schema.decodeUnknownEffect(FileUpload)({
    name: file.name,
    mediaType: file.mediaType,
    base64: file.contents.toString("base64"),
  }).pipe(Effect.orDie)
})
export const linkedCompletion = Effect.fn("Compliance.linkedCompletion")(function* (
  actor: StaffActor,
  c: Case,
  documentId: string,
) {
  const row = (yield* workOf([c.current.id])).find(
    (w) => w.kind === "planned" && w.completionDocumentId === documentId,
  )
  if (!row?.issueId) return yield* missing("compliance_document", documentId)
  const completion = yield* getMaintenanceCompletion(actor, {
    sourceId: row.sourceId,
    branchId: c.p.branchId,
  }).pipe(Effect.catchTag("RepairError", () => invalid("Check the maintenance completion.")))
  if (
    !completion ||
    completion.documentId !== documentId ||
    completion.issueId !== row.issueId ||
    completion.workOrderId !== row.workOrderId
  )
    return yield* invalid(
      "This inspection was recalled or its evidence changed. Refresh Maintenance.",
    )
  const file = yield* document(c.p, completion.issueId, documentId).pipe(
    Effect.catchTag("RepairError", () => invalid("No completion evidence is available.")),
  )
  return { name: file.name, mediaType: file.mediaType, base64: file.content } satisfies FileUpload
})
export const getFile = Effect.fn("Compliance.file")(function* (
  actor: StaffActor,
  input: { programmeId: string; documentId: string },
) {
  const db = yield* Database
  const c = yield* authorisedCase(actor, input.programmeId)
  const file = yield* db.query.complianceDocuments
    .findFirst({ where: { id: input.documentId }, columns: { eventId: true } })
    .pipe(Effect.orDie)
  if (!file) return yield* linkedCompletion(actor, c, input.documentId)
  yield* getEvent(input.programmeId, file.eventId)
  return yield* readFile(file.eventId, input.documentId)
})

export const getEvidencePack = Effect.fn("Compliance.accessPack")(function* (
  actor: StaffActor,
  input: { programmeId: string; eventId: string },
) {
  const c = yield* authorisedCase(actor, input.programmeId)
  const e = yield* getEvent(c.p.id, input.eventId)
  const attempts = yield* attemptsOf([e.id])
  if (!attempts.length) return yield* invalid("Log an access attempt first.")
  const pdf = yield* Effect.promise(() => PDFDocument.create())
  const font = yield* Effect.promise(() => pdf.embedFont(StandardFonts.Helvetica))
  let size = 0
  for (const attempt of attempts) {
    const file = yield* readFile(e.id, attempt.evidenceId)
    const bytes = Buffer.from(file.base64, "base64")
    size += bytes.length
    if (size > C.accessPackLimit)
      return yield* invalid("The evidence exceeds the export limit. Download the individual files.")
    const page = pdf.addPage()
    const rows = [
      "Gas safety access record",
      c.asset.label,
      "Generated " + c.at.toISOString(),
      "Inspection due " + e.dueDate,
      "Attempt " + attempt.attemptNumber + " on " + attempt.attemptedAt,
      "Channel " + attempt.channel,
      "Outcome " + attempt.outcome,
      "Notice hours " + attempt.noticeHoursGiven,
      attempt.formalNotice ? "Formal written notice" : "Routine contact",
      "Logged by " + attempt.actorId,
      file.name,
      "SHA-256 " + digest(bytes),
      "Original evidence attached to this PDF. Open the attachments panel to view it.",
    ]
    page.drawText(rows.map((r) => r.replace(/[^\x20-\x7e]/g, "?")).join("\n"), {
      x: 40,
      y: page.getHeight() - 60,
      size: 11,
      font,
      lineHeight: 22,
      maxWidth: page.getWidth() - 80,
    })
    yield* Effect.promise(() =>
      pdf.attach(bytes, attempt.attemptNumber + "-" + file.name, {
        mimeType: file.mediaType,
        creationDate: new Date(attempt.attemptedAt),
      }),
    )
  }
  const bytes = yield* Effect.promise(() => pdf.save())
  if (bytes.length > FILE_LIMIT)
    return yield* invalid("Download the individual files. The combined PDF exceeds 30 MB.")
  return {
    name: "access-" + e.id + ".pdf",
    mediaType: "application/pdf",
    base64: Buffer.from(bytes).toString("base64"),
  } satisfies FileUpload
})
