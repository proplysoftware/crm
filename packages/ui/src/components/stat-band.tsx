"use client"

import type React from "react"
import { cn } from "@proply/ui/lib/utils"

export interface StatBandMeter {
  filled: number
  total: number
  tone?: "primary" | "success" | "warning" | "info"
}

export interface StatBandItem {
  id: string
  label: string
  shortLabel?: string
  value: React.ReactNode
  suffix?: React.ReactNode
  hint?: string
  caption?: React.ReactNode
  icon?: React.ReactNode
  meter?: StatBandMeter
  active?: boolean
  onClick?: () => void
}

export interface StatBandProps {
  items: StatBandItem[]
  ariaLabel?: string
  className?: string
}

const meterToneClasses: Record<NonNullable<StatBandMeter["tone"]>, string> = {
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  info: "bg-info",
}

const METER_SEGMENTS_MAX = 16

export function StatBand({
  items,
  ariaLabel = "Overview",
  className,
}: StatBandProps): React.ReactElement {
  return (
    <section
      aria-label={ariaLabel}
      className={cn(
        "grid divide-x overflow-hidden rounded-xl border bg-card",
        items.length === 2 && "grid-cols-2",
        items.length === 3 && "grid-cols-3",
        items.length >= 4 && "grid-cols-2 sm:grid-cols-4",
        className,
      )}
    >
      {items.map((item) => {
        const segmentCount = item.meter
          ? Math.max(1, Math.min(METER_SEGMENTS_MAX, item.meter.total))
          : 0
        const filledSegments = item.meter
          ? Math.round((item.meter.filled / Math.max(1, item.meter.total)) * segmentCount)
          : 0
        const meterTone = meterToneClasses[item.meter?.tone ?? "primary"]

        const content = (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-muted-foreground text-xs">
                {item.shortLabel ? (
                  <>
                    <span className="sm:hidden">{item.shortLabel}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </>
                ) : (
                  item.label
                )}
              </span>
              {item.hint && (
                <span className="hidden shrink-0 text-muted-foreground text-xs tabular-nums sm:inline">
                  {item.hint}
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-heading font-semibold text-lg tabular-nums">{item.value}</span>
              {item.suffix && (
                <span className="font-normal text-muted-foreground text-sm">{item.suffix}</span>
              )}
              {item.icon && <span className="ms-0.5 inline-flex items-center">{item.icon}</span>}
            </div>
            {item.meter && (
              <div aria-hidden className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
                {Array.from({ length: segmentCount }, (_, index) => (
                  <span
                    className={cn(
                      "h-full flex-1 rounded-full transition-colors duration-300",
                      index < filledSegments ? meterTone : "bg-muted",
                    )}
                    key={index}
                  />
                ))}
              </div>
            )}
            {item.caption && (
              <span className="hidden truncate text-muted-foreground text-xs sm:block">
                {item.caption}
              </span>
            )}
          </>
        )

        const baseClasses = cn(
          "flex min-w-0 flex-col gap-2 p-3 text-left sm:gap-2.5 sm:px-4 sm:py-3.5",
          item.active && "bg-accent/60",
        )

        if (item.onClick) {
          return (
            <button
              className={cn(
                baseClasses,
                "cursor-pointer outline-none transition-colors duration-150 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              )}
              key={item.id}
              onClick={item.onClick}
              type="button"
            >
              {content}
            </button>
          )
        }

        return (
          <div className={baseClasses} key={item.id}>
            {content}
          </div>
        )
      })}
    </section>
  )
}
