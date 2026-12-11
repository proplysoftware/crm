"use client"

import type React from "react"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { cn } from "@proply/ui/lib/utils"

export interface AppraisalOption<T extends string> {
  value: T
  label: string
}

export interface AppraisalOptionSelectProps<T extends string> {
  value: T | null
  options: ReadonlyArray<AppraisalOption<T>>
  onValueChange: (value: T | null) => void
  placeholder?: string
  clearLabel?: string
  id?: string
  disabled?: boolean
  size?: "sm" | "default" | "lg"
  className?: string
  "aria-label"?: string
}

export function AppraisalOptionSelect<T extends string>({
  value,
  options,
  onValueChange,
  placeholder = "Choose",
  clearLabel,
  id,
  disabled,
  size = "default",
  className,
  "aria-label": ariaLabel,
}: AppraisalOptionSelectProps<T>): React.ReactElement {
  const selected = options.find((option) => option.value === value) ?? null
  return (
    <Select<T | null>
      disabled={disabled}
      onValueChange={(next) => {
        const match = options.find((option) => option.value === next)
        onValueChange(match ? match.value : null)
      }}
      value={selected ? selected.value : null}
    >
      <SelectTrigger aria-label={ariaLabel} className={cn("w-full", className)} id={id} size={size}>
        <SelectValue>
          {selected ? selected.label : <span className="text-muted-foreground">{placeholder}</span>}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {clearLabel && <SelectItem value={null}>{clearLabel}</SelectItem>}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}
