"use client"

import type React from "react"
import { cn } from "@proply/ui/lib/utils"

export interface BarListItem {
  id: string
  label: string
  value: number | null
  display: string
  hint?: string
}

export interface BarListProps {
  items: ReadonlyArray<BarListItem>
  max?: number
  ariaLabel: string
  emptyLabel?: string
  className?: string
}

const PERCENT = 100

export function BarList({
  items,
  max,
  ariaLabel,
  emptyLabel = "No data yet.",
  className,
}: BarListProps): React.ReactElement {
  const ceiling = max ?? Math.max(1, ...items.map((item) => item.value ?? 0))
  if (items.length === 0) {
    return <p className={cn("text-muted-foreground text-sm", className)}>{emptyLabel}</p>
  }
  return (
    <ul aria-label={ariaLabel} className={cn("flex flex-col gap-3", className)}>
      {items.map((item) => {
        const width = item.value === null ? 0 : Math.min(PERCENT, (item.value / ceiling) * PERCENT)
        return (
          <li
            className="group flex flex-col gap-1.5"
            key={item.id}
            title={item.hint ? `${item.label}: ${item.display}. ${item.hint}` : undefined}
          >
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-foreground">{item.label}</span>
              <span className="shrink-0 font-medium text-foreground tabular-nums">
                {item.display}
              </span>
            </div>
            <div aria-hidden className="h-2 w-full overflow-hidden rounded-full bg-muted">
              {width > 0 && (
                <div
                  className="h-full rounded-e-[4px] bg-chart-1 transition-[width,opacity] duration-500 group-hover:opacity-80"
                  style={{ width: `${width}%` }}
                />
              )}
            </div>
            {item.hint && <span className="text-muted-foreground text-xs">{item.hint}</span>}
          </li>
        )
      })}
    </ul>
  )
}
