"use client"

import { CircleCheckIcon, CircleDashedIcon, CircleXIcon } from "lucide-react"
import type React from "react"
import { cn } from "@proply/ui/lib/utils"

export type GateChecklistStatus = "passed" | "failed" | "pending"

export interface GateChecklistItem {
  id: string
  label: string
  detail?: string | null
  status: GateChecklistStatus
}

export interface GateChecklistProps {
  items: ReadonlyArray<GateChecklistItem>
  title?: string
  summary?: React.ReactNode
  action?: React.ReactNode
  emptyLabel?: string
  className?: string
}

const STATUS_STYLES: Record<
  GateChecklistStatus,
  { icon: typeof CircleCheckIcon; className: string; label: string }
> = {
  passed: { icon: CircleCheckIcon, className: "text-success", label: "Passed" },
  failed: { icon: CircleXIcon, className: "text-destructive", label: "Not met" },
  pending: { icon: CircleDashedIcon, className: "text-muted-foreground", label: "Not checked" },
}

export function GateChecklist({
  items,
  title,
  summary,
  action,
  emptyLabel = "Nothing to check.",
  className,
}: GateChecklistProps): React.ReactElement {
  return (
    <section className={cn("flex flex-col gap-2", className)}>
      {(title || action) && (
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          {title && <h2 className="font-medium text-sm">{title}</h2>}
          {action}
        </div>
      )}
      {summary && <div className="text-muted-foreground text-xs">{summary}</div>}
      {items.length === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-3 text-muted-foreground text-sm">
          {emptyLabel}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {items.map((item) => {
            const style = STATUS_STYLES[item.status]
            const Icon = style.icon
            return (
              <li className="flex items-start gap-3 px-4 py-3" key={item.id}>
                <Icon
                  aria-label={style.label}
                  className={cn("mt-0.5 size-4 shrink-0", style.className)}
                />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className={cn("text-sm", item.status === "failed" && "font-medium")}>
                    {item.label}
                  </span>
                  {item.detail && (
                    <span className="text-pretty text-muted-foreground text-xs">{item.detail}</span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
