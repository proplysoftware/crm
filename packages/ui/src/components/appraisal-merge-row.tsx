"use client"

import type React from "react"
import { cn } from "@proply/ui/lib/utils"

export type AppraisalMergeChoice = "mine" | "theirs"

export interface AppraisalMergeRowProps {
  label: string
  mine: React.ReactNode
  theirs: React.ReactNode
  choice: AppraisalMergeChoice
  onChoiceChange: (choice: AppraisalMergeChoice) => void
  mineLabel?: string
  theirsLabel?: string
  className?: string
}

function MergeOption({
  title,
  selected,
  onSelect,
  children,
}: {
  title: string
  selected: boolean
  onSelect: () => void
  children: React.ReactNode
}): React.ReactElement {
  return (
    <button
      aria-pressed={selected}
      className={cn(
        "flex min-h-14 w-full cursor-pointer flex-col items-start gap-1 rounded-lg border px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary bg-primary/6" : "bg-card hover:bg-accent/50",
      )}
      onClick={onSelect}
      type="button"
    >
      <span className="font-medium text-muted-foreground text-xs">{title}</span>
      <span className="wrap-anywhere text-pretty">{children}</span>
    </button>
  )
}

export function AppraisalMergeRow({
  label,
  mine,
  theirs,
  choice,
  onChoiceChange,
  mineLabel = "This device",
  theirsLabel = "Server",
  className,
}: AppraisalMergeRowProps): React.ReactElement {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <span className="font-medium text-sm">{label}</span>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <MergeOption
          onSelect={() => onChoiceChange("mine")}
          selected={choice === "mine"}
          title={mineLabel}
        >
          {mine}
        </MergeOption>
        <MergeOption
          onSelect={() => onChoiceChange("theirs")}
          selected={choice === "theirs"}
          title={theirsLabel}
        >
          {theirs}
        </MergeOption>
      </div>
    </div>
  )
}
