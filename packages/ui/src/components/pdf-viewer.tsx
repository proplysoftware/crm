"use client"
import { useEffect, useState } from "react"
import { pdfUrl, savePdf } from "../lib/pdf"
import { Button } from "./button"

export function PdfViewer({ title, pdf }: { title: string; pdf: string }) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    const next = pdfUrl(pdf)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [pdf])
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="break-words font-heading text-2xl font-semibold">{title}</h1>
        <Button variant="outline" onClick={() => savePdf({ title, pdf })}>
          Download PDF
        </Button>
      </div>
      {url && (
        <iframe
          className="h-[60svh] w-full rounded-xl border bg-muted"
          title={title}
          src={url}
          referrerPolicy="no-referrer"
        />
      )}
    </section>
  )
}
