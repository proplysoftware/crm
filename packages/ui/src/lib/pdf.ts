const objectUrlLifetime = 60_000
export function pdfUrl(pdf: string) {
  const raw = atob(pdf)
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }))
}
export function savePdf({ title, pdf }: { title: string; pdf: string }) {
  const a = document.createElement("a")
  a.href = pdfUrl(pdf)
  a.download = title.replace(/[^\p{L}\p{N} _.-]/gu, "_") + ".pdf"
  a.rel = "noreferrer"
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), objectUrlLifetime)
}
