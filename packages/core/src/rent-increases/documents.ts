import { readFile } from "node:fs/promises"
import { Effect } from "effect"
import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

import {
  RENT_LIMITS,
  type ContactAddress,
  type ReviewDocumentKind,
  type ReviewFile,
} from "@proply/contracts/rent-increases"
import { and, Database, eq, rentIncreaseDocuments as documents } from "@proply/db"

import { londonDate } from "../appraisal/domain/dates"
import { REVIEW } from "./config"
import { missing, problem } from "./errors"
import { makeId, sha256, type ReviewCase } from "./store"

const formDate = (date: string | null) => (date ? date.split("-").toReversed().join("") : "")
const decimal = (pence: bigint) =>
  String(pence / 100n) + "." + String(pence % 100n).padStart(2, "0")
export const money = (pence: bigint) => "£" + decimal(pence)
export const addressLine = (address: ContactAddress) =>
  [address.line1, address.line2, address.town, address.county, address.postcode]
    .filter(Boolean)
    .join(", ")
const frequency = { monthly: "month", weekly: "week", four_weekly: "four weeks" } as const
const badFile = () =>
  problem(
    "INVALID_DOCUMENT",
    "Check the PDF and the names, addresses and signature. All fields must fit the prescribed form.",
    422,
  )

export const form4a = async (review: ReviewCase) => {
  const { state, source: t } = review
  const p = state.proposal
  if (!p) throw badFile()
  const template = await readFile(new URL("./form-4a.pdf", import.meta.url))
  if (sha256(template) !== REVIEW.templateHash) throw badFile()
  const pdf = await PDFDocument.load(template)
  const form = pdf.getForm()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const put = (id: number, value: string) => {
    const field = form.getTextField("Text Field " + id)
    if (!value) return
    const rect = field.acroField.getWidgets()[0]?.getRectangle()
    if (!rect) throw badFile()
    const lines = value.split("\n")
    const width = Math.max(...lines.map((line) => font.widthOfTextAtSize(line, 1)))
    const size = Math.min(
      11,
      Math.floor((rect.width - 6) / width),
      Math.floor((rect.height - 3) / (lines.length * 1.3)),
    )
    if (size < 7) throw badFile()
    field.setText(value)
    field.setFontSize(size)
    field.updateAppearances(font)
  }
  const address = (a: ContactAddress, keys: readonly [number, number, number, number, number]) => {
    put(keys[0], a.line1)
    put(keys[1], a.line2 ?? "")
    put(keys[2], a.town)
    put(keys[3], a.county ?? "")
    put(keys[4], a.postcode.replaceAll(" ", "").toUpperCase())
  }
  put(109, t.tenants.map((r) => r.name).join("\n"))
  address(t.address, [93, 92, 91, 90, 1018])
  put(95, t.owners.map((r) => r.name).join(", "))
  address(t.landlordAddress, [107, 106, 105, 104, 103])
  put(128, t.agentName)
  address(t.agentAddress, [1017, 1016, 1015, 1011, 1010])
  put(127, t.agentPhone)
  put(101, t.agentEmail)
  put(114, decimal(t.rentPence))
  put(113, frequency[t.frequency])
  put(102, formDate(t.originalTermStartDate))
  put(1014, formDate(t.lastIncrease))
  put(1012, formDate(t.firstIncrease))
  put(116, decimal(p.proposedRentPence))
  put(115, frequency[t.frequency])
  put(108, formDate(p.effectiveDate))
  const charges = ["councilTax", "water", "fuel", "communications", "fixedServices"] as const
  charges.forEach((key, i) => {
    put(129 + 2 * i, t.charges[key] ? decimal(t.charges[key]) : "nil")
    put(130 + 2 * i, p.charges[key] ? decimal(p.charges[key]) : "nil")
  })
  if (state.signedAt && state.signedBy) {
    put(111, state.signedBy)
    form.getCheckBox("Check Box 36").check()
    put(112, state.signedBy)
    put(1013, formDate(londonDate(new Date(state.signedAt))))
  } else {
    pdf
      .getPages()[0]
      ?.drawText("DRAFT - NOT SIGNED", { x: 56, y: 56, color: rgb(0.7, 0, 0), size: 14, font })
  }
  form.flatten()
  return pdf.save()
}

const titles = {
  market_review: "Landlord rent review",
  certificate: "Certificate of service",
  confirmation: "Rent confirmation",
  tribunal_pack: "Tribunal evidence schedule",
  withdrawal: "Rent notice withdrawn",
  correction: "Invalid notice",
  payment_notice: "Payment instruction",
  form_4a: "Draft Form 4A",
  signed_form_4a: "Form 4A",
  evidence: "Evidence",
} as const

export const letter = async (review: ReviewCase, kind: ReviewDocumentKind, extra: string[]) => {
  const { source: t, state } = review
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const lines = [
    t.agentName,
    addressLine(t.agentAddress),
    t.agentPhone,
    t.agentEmail,
    "",
    londonDate(review.updatedAt),
    review.id,
    "Housing Act 1988, section 13",
    addressLine(t.address),
    "Landlord: " + t.owners.map((o) => o.name).join(", "),
    "Tenant: " + t.tenants.map((o) => o.name).join(", "),
    "Previous rent: " + money(t.rentPence) + " per " + frequency[t.frequency],
    "",
  ]
  const p = state.proposal
  if (p && (kind === "market_review" || kind === "certificate" || kind === "tribunal_pack")) {
    lines.push(
      "Proposed rent: " + money(p.proposedRentPence) + " per " + frequency[t.frequency],
      "Proposed start: " + p.effectiveDate,
    )
    if (kind === "certificate" && state.service) {
      const s = state.service
      lines.push(
        "Form 4A SHA-256: " + s.formHash,
        "Dispatch: " + s.dispatchedAt,
        "Delivery: " + p.method.replaceAll("_", " "),
        "Deemed service: " + s.deemedServiceDate,
        "Witness: " + s.witness,
        "Proof file: " + s.evidenceId,
      )
      for (const proof of s.proof)
        lines.push(
          (t.tenants.find((c) => c.id === proof.partyId)?.name ?? "") +
            ": " +
            proof.receipt +
            " " +
            (proof.tracking ?? ""),
        )
    } else {
      for (const c of p.comparables)
        lines.push(
          c.address +
            "  " +
            money(c.rentPence) +
            " per " +
            frequency[t.frequency] +
            "  " +
            c.observedOn +
            "  " +
            c.source,
        )
      lines.push(p.notes)
    }
  }
  if (state.outcome && kind === "confirmation")
    lines.push(
      "New rent: " + money(state.outcome.rentPence) + " per " + frequency[t.frequency],
      "New rent starts: " + state.outcome.effectiveDate,
    )
  if (kind === "withdrawal" || kind === "correction")
    lines.push("The proposed change does not apply. Continue paying the previous rent.")
  lines.push(...extra)
  let page = pdf.addPage()
  let y = page.getHeight() - 62
  page.drawText(titles[kind], { x: 50, y, font: bold, size: 20 })
  y -= 40
  for (const line of lines.join("\n").split("\n")) {
    const words = line.split(/\s+/)
    let row = ""
    const flush = () => {
      if (y < 50) {
        page = pdf.addPage()
        y = page.getHeight() - 62
      }
      page.drawText(row, { x: 50, y, font, size: 11 })
      y -= 17
      row = ""
    }
    for (const word of words) {
      if (font.widthOfTextAtSize(row + " " + word, 11) > 490) flush()
      for (const char of word) {
        if (font.widthOfTextAtSize(row + char, 11) > 490) flush()
        row += char
      }
      row += " "
    }
    flush()
  }
  return pdf.save()
}

export const saveDocument = Effect.fn("RentIncrease.document")(function* (
  review: ReviewCase,
  kind: ReviewDocumentKind,
  extra: string[] = [],
  evidence?: string,
  attachments: readonly ReviewFile[] = [],
) {
  const db = yield* Database
  const bytes = yield* Effect.tryPromise({
    try: async () => {
      if (evidence) {
        const data = Buffer.from(evidence, "base64")
        if (
          data.length > RENT_LIMITS.evidenceBytes ||
          data.toString("base64") !== evidence ||
          !data.subarray(-1024).includes("%%EOF")
        )
          throw badFile()
        const pdf = await PDFDocument.load(data, {
          throwOnInvalidObject: true,
          updateMetadata: false,
        })
        if (!pdf.getPageCount()) throw badFile()
        return data
      }
      if (kind === "form_4a" || kind === "signed_form_4a") return form4a(review)
      const cover = await letter(review, kind, extra)
      if (attachments.length === 0) return cover
      const bundle = await PDFDocument.load(cover)
      for (const file of attachments) {
        const part = await PDFDocument.load(Buffer.from(file.base64, "base64"))
        for (const page of await bundle.copyPages(part, part.getPageIndices())) bundle.addPage(page)
      }
      return bundle.save()
    },
    catch: badFile,
  })
  const id = makeId("rid")
  const hash = sha256(bytes)
  yield* db
    .insert(documents)
    .values({
      id,
      caseId: review.id,
      kind,
      hash,
      base64: Buffer.from(bytes).toString("base64"),
      createdAt: review.updatedAt,
    })
    .pipe(Effect.orDie)
  return { id, hash }
})
export const readDocument = Effect.fn("RentIncrease.file")(function* (caseId: string, id: string) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(documents)
    .where(and(eq(documents.caseId, caseId), eq(documents.id, id)))
    .pipe(Effect.orDie)
  if (!row) return yield* missing()
  if (sha256(Buffer.from(row.base64, "base64")) !== row.hash) return yield* badFile()
  return {
    hash: row.hash,
    base64: row.base64,
    name: (row.voided ? "void-" : "") + row.kind + "-" + row.id + ".pdf",
  } satisfies ReviewFile
})

export const tribunalPack = Effect.fn("RentIncrease.tribunalPack")(function* (
  review: ReviewCase,
  referralId?: string,
) {
  const db = yield* Database
  const { state: s } = review
  if (!s.service || !referralId || !s.referral) return yield* badFile()
  const find = Effect.fn("RentIncrease.packItem")(function* (
    kind: "signed_form_4a" | "certificate",
  ) {
    const row = yield* db.query.rentIncreaseDocuments
      .findFirst({ where: { caseId: review.id, kind, voided: false }, columns: { id: true } })
      .pipe(Effect.orDie)
    if (!row) return yield* badFile()
    return yield* readDocument(review.id, row.id)
  })
  const notice = yield* find("signed_form_4a")
  if (notice.hash !== s.service.formHash) return yield* badFile()
  const items = [
    notice,
    yield* find("certificate"),
    yield* readDocument(review.id, s.service.evidenceId),
    yield* readDocument(review.id, referralId),
  ]
  return yield* saveDocument(
    review,
    "tribunal_pack",
    [
      "Tribunal reference: " + s.referral.reference,
      "Application submitted: " + s.referral.submittedDate,
      "Enclosed: signed Form 4A, certificate of service, delivery proof and referral evidence.",
      "Check the referral evidence for the signed agreement, condition reports and certificates before submission.",
      ...items.map((item) => item.name + " SHA-256 " + item.hash),
    ],
    undefined,
    items,
  )
})
