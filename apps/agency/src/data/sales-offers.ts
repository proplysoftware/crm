import type { StatusTone } from "@proply/ui/components/status-dot"
export const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (letter) => letter.toUpperCase())
export const tone = (status: string): StatusTone => {
  if (
    ["passed", "accepted", "completed", "financially_verified", "delivered", "clear"].includes(
      status,
    )
  )
    return "success"
  if (["failed", "fallen_through", "withdrawn", "declined", "blocked"].includes(status))
    return "destructive"
  if (["pending", "revised", "refer", "awaiting_dispatch"].includes(status)) return "warning"
  return "info"
}
export const money = (pence: number, currency: string) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: pence % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(pence / 100)
const london = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "2-digit",
  month: "short",
  year: "numeric",
})
export const date = (value?: string | null) => (value ? london.format(new Date(value)) : "—")
