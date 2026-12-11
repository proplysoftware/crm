"use client"

import { CheckIcon } from "lucide-react"
import type React from "react"
import { type StatusTone, StatusPill } from "@proply/ui/components/status-dot"
import { cn } from "@proply/ui/lib/utils"

export type StatusTrackStepState = "done" | "current" | "upcoming"

export interface StatusTrackStep {
  id: string
  label: string
  caption?: string | null
  state: StatusTrackStepState
}

export interface StatusTrackEndState {
  label: string
  tone: StatusTone
}

export interface StatusTrackProps {
  steps: ReadonlyArray<StatusTrackStep>
  endState?: StatusTrackEndState | null
  ariaLabel?: string
  className?: string
}

export function StatusTrack({
  steps,
  endState,
  ariaLabel = "Progress",
  className,
}: StatusTrackProps): React.ReactElement {
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4", className)}>
      <ol aria-label={ariaLabel} className="grid gap-3 sm:auto-cols-fr sm:grid-flow-col">
        {steps.map((step, index) => (
          <li
            aria-current={step.state === "current" ? "step" : undefined}
            className="flex items-start gap-2.5 sm:flex-col sm:gap-2"
            key={step.id}
          >
            <div className="flex items-center gap-2 sm:w-full">
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border font-medium text-[10px] tabular-nums",
                  step.state === "done" && "border-primary bg-primary text-primary-foreground",
                  step.state === "current" && "border-primary text-primary ring-2 ring-primary/20",
                  step.state === "upcoming" && "border-border text-muted-foreground",
                )}
              >
                {step.state === "done" ? <CheckIcon className="size-3" /> : index + 1}
              </span>
              {index < steps.length - 1 && (
                <span
                  aria-hidden
                  className={cn(
                    "hidden h-px flex-1 sm:block",
                    step.state === "done" ? "bg-primary" : "bg-border",
                  )}
                />
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span
                className={cn(
                  "text-sm",
                  step.state === "upcoming"
                    ? "text-muted-foreground"
                    : "font-medium text-foreground",
                )}
              >
                {step.label}
              </span>
              {step.caption && (
                <span className="text-muted-foreground text-xs tabular-nums">{step.caption}</span>
              )}
            </div>
          </li>
        ))}
      </ol>
      {endState && (
        <div className="flex items-center gap-2 border-t pt-3">
          <StatusPill label={endState.label} tone={endState.tone} />
        </div>
      )}
    </div>
  )
}
