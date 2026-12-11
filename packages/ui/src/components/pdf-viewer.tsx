"use client"
import { useCallback } from "react"
import { pdfUrl, savePdf } from "../lib/pdf"
import { Button } from "./button"

export function PdfViewer({ title, pdf }: { title: string; pdf: string }) {
  const attach = useCallback(
    (viewer: HTMLObjectElement | null) => {
      if (!viewer) return
      const next = pdfUrl(pdf)
      viewer.data = next
      return () => URL.revokeObjectURL(next)
    },
    [pdf],
  )
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="break-words font-heading text-2xl font-semibold">{title}</h1>
        <Button variant="outline" onClick={() => savePdf({ title, pdf })}>
          Download PDF
        </Button>
      </div>
      <object
        className="h-[60svh] w-full rounded-xl border bg-muted"
        aria-label={title}
        ref={attach}
        type="application/pdf"
      >
        <p className="p-4">Download the PDF to read it on this device.</p>
      </object>
    </section>
  )
}
