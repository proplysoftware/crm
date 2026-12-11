"use client"

import type React from "react"
import {
  type AppraisalProvenance,
  AppraisalProvenanceBadge,
} from "@proply/ui/components/appraisal-fact-field"
import { cn } from "@proply/ui/lib/utils"

export interface AppraisalDefinitionItem {
  id: string
  label: string
  value: React.ReactNode
  meta?: React.ReactNode
  provenance?: AppraisalProvenance | null
  action?: React.ReactNode
}

export interface AppraisalDefinitionListProps {
  items: ReadonlyArray<AppraisalDefinitionItem>
  emptyValue?: React.ReactNode
  className?: string
}

export function AppraisalDefinitionList({
  items,
  emptyValue = "Not recorded",
  className,
}: AppraisalDefinitionListProps): React.ReactElement {
  return (
    <dl className={cn("flex flex-col divide-y rounded-xl border bg-card", className)}>
      {items.map((item) => {
        const empty = item.value === null || item.value === undefined || item.value === ""
        return (
          <div
            className="grid grid-cols-1 gap-1 px-3.5 py-2.5 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-center sm:gap-3"
            key={item.id}
          >
            <dt className="text-muted-foreground text-xs">{item.label}</dt>
            <dd className="flex min-w-0 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <span className={cn("min-w-0 text-pretty", empty && "text-muted-foreground")}>
                  {empty ? emptyValue : item.value}
                </span>
                {item.provenance !== undefined && (
                  <AppraisalProvenanceBadge provenance={item.provenance} />
                )}
              </span>
              {item.meta && <span className="text-muted-foreground text-xs">{item.meta}</span>}
            </dd>
            {item.action ? (
              <div className="flex justify-start sm:justify-end">{item.action}</div>
            ) : (
              <span />
            )}
          </div>
        )
      })}
    </dl>
  )
}
