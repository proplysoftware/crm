import { Effect } from "effect"
import { PDFDict, PDFDocument, PDFName, PageSizes, StandardFonts, rgb } from "pdf-lib"
import { Storage } from "@proply/storage"
import { SignatureConsent } from "@proply/contracts/accounting"
import type { documents, esignEnvelopes, esignSigners } from "@proply/db"
import { SIGNING } from "./config"
import { fail, hash, id, unavailable } from "./shared"

export const VaultLive = Storage.layer
export const storeFile = Effect.fn(function* (
  prefix: string,
  data: Uint8Array,
  type = "application/pdf",
) {
  const storage = yield* Storage
  const key = prefix + "/" + id()
  if (!storage.enabled || !(yield* storage.put(key, data, type)))
    return yield* unavailable("Private document storage is unavailable.")
  return key
})
export const readFile = Effect.fn(function* (key: string | null, digest: string | null) {
  const storage = yield* Storage
  if (!key || !digest || !storage.read) return yield* unavailable("The file is unavailable.")
  const data = yield* storage.read(key)
  if (!data || hash(data) !== digest) return yield* unavailable("File integrity check failed.")
  return data
})
export const validatePdf = (encoded: string) =>
  Effect.tryPromise({
    try: async () => {
      const bytes = Buffer.from(encoded, "base64")
      if (bytes.toString("base64") !== encoded || bytes.subarray(0, 5).toString() !== "%PDF-")
        throw new Error()
      const pdf = await PDFDocument.load(bytes, {
        updateMetadata: false,
        throwOnInvalidObject: true,
      })
      if (!pdf.getPageCount() || pdf.getPageCount() > SIGNING.maxPages) throw new Error()
      for (const [, object] of pdf.context.enumerateIndirectObjects()) {
        if (
          object instanceof PDFDict &&
          [
            "OpenAction",
            "AA",
            "JavaScript",
            "JS",
            "EmbeddedFiles",
            "RichMediaContent",
            "XFA",
            "Launch",
          ].some((name) => object.has(PDFName.of(name)))
        )
          throw new Error()
      }
      return bytes
    },
    catch: () => fail("Upload an unencrypted PDF without active content."),
  })
const pageStyle = { margin: 48, line: 16, columns: 83, heading: 17, body: 10 } as const
const printable = (text: string) =>
  Array.from(text, (c) => {
    const code = c.codePointAt(0) ?? 0
    return code >= 32 && code <= 126
      ? c
      : code === 163
        ? c
        : "[U+" + code.toString(16).toUpperCase() + "]"
  }).join("")
const append = async (pdf: PDFDocument, title: string, lines: readonly string[]) => {
  const font = await pdf.embedFont(StandardFonts.Courier)
  const heading = await pdf.embedFont(StandardFonts.HelveticaBold)
  const { margin, line, columns } = pageStyle
  const page = () => {
    const p = pdf.addPage(PageSizes.A4)
    p.drawText(title, {
      x: margin,
      y: p.getHeight() - margin,
      size: pageStyle.heading,
      font: heading,
      color: rgb(0.05, 0.23, 0.26),
    })
    return p
  }
  let p = page()
  let y = p.getHeight() - 2 * margin
  for (const value of lines) {
    const text = printable(value)
    for (let i = 0; i < Math.max(text.length, 1); i += columns) {
      if (y < margin) {
        p = page()
        y = p.getHeight() - 2 * margin
      }
      p.drawText(text.slice(i, i + columns), { x: margin, y, size: pageStyle.body, font })
      y -= line
    }
  }
}
export const reportPdf = (title: string, lines: readonly string[]) =>
  Effect.tryPromise({
    try: async () => {
      const pdf = await PDFDocument.create()
      await append(pdf, title, lines)
      return pdf.save()
    },
    catch: () => unavailable("Could not create the PDF."),
  })
export type Envelope = typeof esignEnvelopes.$inferSelect
export type Signer = typeof esignSigners.$inferSelect
export type Document = typeof documents.$inferSelect
export const stamp = Effect.fn(function* (
  doc: Document,
  envelope: Envelope,
  signers: readonly Signer[],
) {
  const source = yield* readFile(doc.storageKey, doc.sha256)
  const rows = [
    doc.title,
    "Envelope " + envelope.id,
    "Original SHA-256 " + doc.sha256,
    SignatureConsent,
    "",
  ]
  const history = [
    doc.title,
    "Envelope " + envelope.id,
    "Original SHA-256 " + doc.sha256,
    "Created " + doc.createdAt.toISOString(),
    "Sent " + envelope.sentAt?.toISOString(),
  ]
  for (const s of signers.toSorted(
    (a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0),
  )) {
    if (!s.signedAt || s.preSignSha256 !== doc.sha256)
      return yield* fail("Missing signature evidence.")
    const signature = yield* readFile(s.signatureKey, s.signatureHash)
    rows.push(
      s.role + " signed " + s.signedAt.toISOString(),
      new TextDecoder().decode(signature),
      "",
    )
    history.push(
      "",
      s.name + " <" + s.email + "> " + s.role,
      "Invited " + s.notifiedAt?.toISOString(),
      "Viewed " + s.viewedAt?.toISOString() + " IP " + s.viewedIp,
      "Signed " + s.signedAt.toISOString() + " IP " + s.signedIp,
      "Agent " + s.signedAgent,
      "Consent " + s.consentVersion,
      "Signature SHA-256 " + s.signatureHash,
    )
  }
  const signed = yield* Effect.tryPromise({
    try: async () => {
      const pdf = await PDFDocument.load(source, { updateMetadata: false })
      if (pdf.getForm().getFields().length) pdf.getForm().flatten()
      await append(pdf, "Electronic signatures", rows)
      await append(pdf, "Signing history", history)
      return pdf.save()
    },
    catch: () => unavailable("Could not stamp the PDF."),
  })
  const postSignSha256 = hash(signed)
  const audit = yield* reportPdf("Audit certificate", [
    ...history,
    "",
    "Signed SHA-256 " + postSignSha256,
  ])
  const prefix = doc.organisationId + "/signed/" + envelope.id
  const signedKey = yield* storeFile(prefix, signed)
  const auditKey = yield* storeFile(prefix, audit)
  return { signedKey, auditKey, postSignSha256, auditSha256: hash(audit) }
})
