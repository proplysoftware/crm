import type { PayoutFile, Breakdown } from "@proply/contracts/payouts"

const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 })
export function pounds(pence: bigint) {
  const abs = pence < 0n ? -pence : pence
  return (
    (pence < 0n ? "-£" : "£") + whole.format(abs / 100n) + "." + String(abs % 100n).padStart(2, "0")
  )
}

export const downloadPayoutFile = async (file: PayoutFile) => {
  const bytes = Uint8Array.from(atob(file.base64), (ch) => ch.charCodeAt(0))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  if (
    Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("") !==
    file.sha256
  )
    throw new Error("File verification failed. Please try again.")
  const url = URL.createObjectURL(
    new Blob([bytes], { type: file.name.endsWith(".pdf") ? "application/pdf" : "text/csv" }),
  )
  const link = document.createElement("a")
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export const statementFigures = (x: Breakdown) => [
  { id: "opening", label: "Brought forward", value: pounds(x.opening) },
  { id: "rent", label: "Cleared rent", value: pounds(x.rent) },
  { id: "other", label: "Other funds and adjustments", value: pounds(x.other) },
  { id: "fees", label: "Fees", value: pounds(-x.fee) },
  { id: "vat", label: "VAT on fees", value: pounds(-x.vat) },
  { id: "expenses", label: "Contractor costs", value: pounds(-x.expenses) },
  { id: "tax", label: "NRL tax withheld", value: pounds(-x.tax) },
  {
    id: "float",
    label: "Maintenance float change",
    value: pounds(-x.floatDelta),
    meta: pounds(x.float) + " held",
  },
  {
    id: "reserve",
    label: "Other retention change",
    value: pounds(-x.retentionDelta),
    meta: pounds(x.retention) + " held",
  },
  { id: "net", label: "Available", value: pounds(x.available) },
  { id: "carry", label: "Carried forward", value: pounds(x.carry) },
  { id: "payout", label: "Payment", value: pounds(x.payout) },
]
