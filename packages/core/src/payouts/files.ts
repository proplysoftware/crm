import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { Effect, Option, Redacted, Schema } from "effect"
import { PDFDocument, StandardFonts, rgb } from "pdf-lib"
import { BankDetails, BankProof, type Snapshot, type PayoutFile } from "@proply/contracts/payouts"
import { and, Database, eq, payoutFiles } from "@proply/db"
import { Storage } from "@proply/storage"
import { optionalSecret } from "../integrations/env"
import { addLondonDays } from "../appraisal/domain/dates"
import { PAYOUTS as C } from "./config"
import { failure, missing, pounds } from "./domain"
import { type Desk, digest, invalidStored } from "./shared"

const money = (n: bigint) => "£" + pounds(n)
export const bankKey = optionalSecret("PAYOUT_ENCRYPTION_KEY").pipe(
  Effect.map((value) => {
    if (Option.isNone(value)) return null
    const secret = Redacted.value(value.value)
    return /^[a-f0-9]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : null
  }),
)
const key = bankKey.pipe(
  Effect.flatMap((k) =>
    k?.length === C.keyBytes
      ? Effect.succeed(k)
      : Effect.fail(
          failure(
            "BANK_UNAVAILABLE",
            "Configure the payout encryption key before handling bank details.",
          ),
        ),
  ),
)
export const seal = Effect.fn("Payout.seal")(function* (id: string, plain: Uint8Array) {
  const nonce = randomBytes(C.nonceBytes)
  const cipher = createCipheriv("aes-256-gcm", yield* key, nonce)
  cipher.setAAD(Buffer.from(id))
  const encoded = Buffer.concat([cipher.update(plain), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), encoded]).toString("base64")
})
const open = Effect.fn("Payout.open")(function* (id: string, sealed: string) {
  const secret = yield* key
  return yield* Effect.try({
    try: () => {
      const data = Buffer.from(sealed, "base64")
      const start = C.nonceBytes + C.tagBytes
      const cipher = createDecipheriv("aes-256-gcm", secret, data.subarray(0, C.nonceBytes))
      cipher.setAAD(Buffer.from(id))
      cipher.setAuthTag(data.subarray(C.nonceBytes, start))
      return Buffer.concat([cipher.update(data.subarray(start)), cipher.final()])
    },
    catch: invalidStored,
  })
})
export const readProof = (id: string, sealed: string) =>
  open(id + ":proof", sealed).pipe(
    Effect.flatMap((bytes) =>
      Schema.decodeUnknownEffect(Schema.fromJsonString(BankProof))(bytes.toString("utf8")).pipe(
        Effect.mapError(invalidStored),
      ),
    ),
  )
export const saveProof = (id: string, proof: BankProof) =>
  seal(id + ":proof", Buffer.from(Schema.encodeSync(Schema.fromJsonString(BankProof))(proof)))
export const readBank = (id: string, sealed: string) =>
  open(id, sealed).pipe(
    Effect.flatMap((bytes) =>
      Schema.decodeUnknownEffect(Schema.fromJsonString(BankDetails))(bytes.toString("utf8")).pipe(
        Effect.mapError(invalidStored),
      ),
    ),
  )

type Kind = (typeof payoutFiles.$inferSelect)["kind"]
export const saveFile = Effect.fn("Payout.saveFile")(function* (
  ctx: Desk,
  id: string,
  kind: Kind,
  name: string,
  bytes: Uint8Array,
) {
  const sha256 = digest(bytes)
  const data = kind === "export" ? yield* seal(id, bytes) : Buffer.from(bytes).toString("base64")
  yield* ctx.db
    .insert(payoutFiles)
    .values({ ...ctx.scope, id, kind, name, sha256, data })
    .pipe(Effect.orDie)
  return sha256
})

export const loadFile = Effect.fn("Payout.loadFile")(function* (
  organisationId: string,
  id: string,
  kind: Kind,
  expected?: string | null,
) {
  const db = yield* Database
  const file = yield* db.query.payoutFiles
    .findFirst({ where: { organisationId, id, kind } })
    .pipe(Effect.orDie)
  if (!file) return yield* missing()
  const bytes = kind === "export" ? yield* open(id, file.data) : Buffer.from(file.data, "base64")
  if (digest(bytes) !== file.sha256 || (expected !== undefined && expected !== file.sha256))
    return yield* invalidStored()
  return {
    name: file.name,
    sha256: file.sha256,
    base64: bytes.toString("base64"),
  } satisfies PayoutFile
})

export const archiveFiles = Effect.gen(function* () {
  const storage = yield* Storage
  if (!storage.enabled) return 0
  const db = yield* Database
  const files = yield* db.query.payoutFiles
    .findMany({
      where: { archivedAt: { isNull: true } },
      limit: C.archiveBatch,
      orderBy: { createdAt: "asc" },
    })
    .pipe(Effect.orDie)
  let archived = 0
  for (const file of files) {
    const path = ["payouts", file.organisationId, file.id, file.kind, file.sha256].join("/")
    const bytes = Buffer.from(file.data, "base64")
    if (file.kind !== "export" && digest(bytes) !== file.sha256) continue
    const ok = yield* storage.put(
      path,
      bytes,
      file.kind === "export" ? "application/octet-stream" : "application/pdf",
    )
    if (!ok) continue
    yield* db
      .update(payoutFiles)
      .set({ archivedAt: new Date() })
      .where(and(eq(payoutFiles.id, file.id), eq(payoutFiles.kind, file.kind)))
      .pipe(Effect.orDie)
    archived++
  }
  return archived
}).pipe(Effect.provide(Storage.layer))

interface PageWriter {
  row: (label: string, value?: string, heading?: boolean) => void
  wrap: (text: string) => void
}
export const renderPdf = (reference: string, write: (page: PageWriter) => void) =>
  Effect.tryPromise({
    try: async () => {
      const pdf = await PDFDocument.create()
      pdf.setTitle(reference)
      const font = await pdf.embedFont(StandardFonts.Helvetica)
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
      const supported = new Set(font.getCharacterSet())
      const safe = (s: string) =>
        Array.from(s, (c) => (supported.has(c.codePointAt(0) ?? 0) ? c : "?")).join("")

      let page = pdf.addPage()
      let y = 780
      const row = (label: string, value = "", heading = false) => {
        if (y < 55) {
          page = pdf.addPage()
          y = 780
        }
        const face = heading ? bold : font
        const size = heading ? 13 : 10
        const width = face.widthOfTextAtSize(safe(value), size)
        const options = { font: face, size, y, color: rgb(0.09, 0.16, 0.25) }
        page.drawText(safe(label), { ...options, x: 48 })
        if (value) page.drawText(safe(value), { ...options, x: 545 - width })
        y -= heading ? 28 : 19
      }
      const wrap = (text: string) => {
        let line = ""
        for (const c of safe(text)) {
          if (font.widthOfTextAtSize(line + c, 10) > 485) {
            row(line)
            line = ""
          }
          line += c
        }
        if (line) row(line)
      }
      write({ row, wrap })
      return pdf.save()
    },
    catch: invalidStored,
  })
export const statementPdf = (reference: string, date: string, snapshot: Snapshot, topUp = false) =>
  renderPdf(reference, ({ row, wrap }) => {
    const x = snapshot.breakdown
    row(topUp ? "Landlord funds request" : "Landlord statement", reference, true)
    wrap(snapshot.owner)
    wrap(snapshot.address)
    row("Through " + date, "Share " + pounds(BigInt(snapshot.shareBps)) + "%")
    row("")
    row("Opening balance", money(x.opening))
    row("Cleared rent", money(x.rent))
    row("Other receipts and adjustments", money(x.other))
    row("Agency fees", money(-x.fee))
    row("VAT", money(-x.vat))
    row("Contractor invoices", money(-x.expenses))
    row("Non-resident landlord tax withheld", money(-x.tax))
    row("Change in maintenance float", money(-x.floatDelta))
    row("Change in other retentions", money(-x.retentionDelta))
    row("Net available", money(x.available), true)
    row("Closing float", money(x.float))
    row("Other funds retained", money(x.retention))
    row("Carried balance", money(x.carry))
    row(topUp ? "Top-up due" : "Landlord payment", money(topUp ? -x.available : x.payout), true)
    if (topUp) {
      row("Due date", addLondonDays(date, C.topUpDays))
      wrap(
        "Quote " +
          reference +
          " when paying the agency client account. Confirm bank instructions with the branch by phone.",
      )
    }
    if (snapshot.sources.length) row("Included items", "", true)
    for (const source of snapshot.sources) {
      row(source.date + "   " + source.kind, money(source.amount))
      wrap((source.tenancyId ?? "Vacant property") + " / " + source.id)
    }
  })
