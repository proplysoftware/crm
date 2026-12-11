"use client"

import { CheckIcon } from "lucide-react"
import type React from "react"
import { Button } from "@proply/ui/components/button"
import { StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { cn } from "@proply/ui/lib/utils"

export type AppraisalProvenance = "owner_stated" | "valuer_confirmed" | "corrected"

const PROVENANCE_META: Record<AppraisalProvenance, { label: string; tone: StatusTone }> = {
  owner_stated: { label: "Owner stated", tone: "warning" },
  valuer_confirmed: { label: "Confirmed", tone: "success" },
  corrected: { label: "Corrected", tone: "info" },
}

export function AppraisalProvenanceBadge({
  provenance,
  className,
}: {
  provenance: AppraisalProvenance | null
  className?: string
}): React.ReactElement | null {
  if (provenance === null) return null
  const meta = PROVENANCE_META[provenance]
  return (
    <StatusPill
      className={cn("h-5 px-2 text-[11px]", className)}
      label={meta.label}
      tone={meta.tone}
    />
  )
}

export interface AppraisalFactFieldProps {
  label: string
  provenance: AppraisalProvenance | null
  htmlFor?: string
  hint?: React.ReactNode
  canConfirm?: boolean
  onConfirm?: () => void
  confirmLabel?: string
  children: React.ReactNode
  className?: string
}

export function AppraisalFactField({
  label,
  provenance,
  htmlFor,
  hint,
  canConfirm = false,
  onConfirm,
  confirmLabel = "Confirm",
  children,
  className,
}: AppraisalFactFieldProps): React.ReactElement {
  const showConfirm = canConfirm && onConfirm !== undefined && provenance !== "valuer_confirmed"
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <label className="truncate font-medium text-sm" htmlFor={htmlFor}>
            {label}
          </label>
          <AppraisalProvenanceBadge provenance={provenance} />
        </div>
        {showConfirm && (
          <Button
            className="shrink-0"
            onClick={onConfirm}
            size="sm"
            type="button"
            variant="outline"
          >
            <CheckIcon />
            {confirmLabel}
          </Button>
        )}
      </div>
      {children}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  )
}
