import { PDFDocument } from "pdf-lib"
import { expect, it } from "vitest"
import { form4a, letter } from "./documents"
import { review } from "./fixtures"

it("preserves all nine prescribed pages, flattens and locks the signed form", async () => {
  const signed = {
    ...review,
    state: {
      ...review.state,
      signedAt: review.updatedAt.toISOString(),
      signedBy: "Authorised Agent",
    },
  }
  const doc = await PDFDocument.load(await form4a(signed))
  expect(doc.getPageCount()).toBe(9)
  expect(doc.getForm().getFields()).toHaveLength(0)
  const draft = await PDFDocument.load(await form4a(review))
  expect(draft.getPageCount()).toBe(9)
  const report = await PDFDocument.load(await letter(review, "market_review", []))
  expect(report.getPageCount()).toBe(1)
})
