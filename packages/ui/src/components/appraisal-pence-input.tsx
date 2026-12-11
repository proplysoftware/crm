"use client"

import type React from "react"
import { useState } from "react"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@proply/ui/components/input-group"
import { cn } from "@proply/ui/lib/utils"

const PENCE_PER_POUND = 100
const MAX_POUND_DECIMALS = 2
const GROUPED_POUNDS = new Intl.NumberFormat("en-GB", {
  minimumFractionDigits: 0,
  maximumFractionDigits: MAX_POUND_DECIMALS,
})

function penceToEditableText(pence: number | null): string {
  if (pence === null) return ""
  const pounds = pence / PENCE_PER_POUND
  return Number.isInteger(pounds) ? String(pounds) : pounds.toFixed(MAX_POUND_DECIMALS)
}

function penceToDisplayText(pence: number | null): string {
  if (pence === null) return ""
  return GROUPED_POUNDS.format(pence / PENCE_PER_POUND)
}

function parsePounds(text: string, allowNegative: boolean): number | null | undefined {
  const cleaned = text.replace(/[,\s£]/g, "")
  if (cleaned === "" || cleaned === "-") return null
  const pattern = allowNegative ? /^-?\d+(\.\d{0,2})?$/ : /^\d+(\.\d{0,2})?$/
  if (!pattern.test(cleaned)) return undefined
  return Math.round(Number(cleaned) * PENCE_PER_POUND)
}

export interface AppraisalPenceInputProps {
  value: number | null
  onValueChange: (pence: number | null) => void
  id?: string
  placeholder?: string
  disabled?: boolean
  allowNegative?: boolean
  suffix?: React.ReactNode
  size?: "sm" | "default" | "lg"
  className?: string
  "aria-label"?: string
}

export function AppraisalPenceInput({
  value,
  onValueChange,
  id,
  placeholder,
  disabled,
  allowNegative = false,
  suffix,
  size = "default",
  className,
  "aria-label": ariaLabel,
}: AppraisalPenceInputProps): React.ReactElement {
  const [draft, setDraft] = useState<string | null>(null)
  const invalid = draft !== null && parsePounds(draft, allowNegative) === undefined
  const text = draft ?? penceToDisplayText(value)

  return (
    <InputGroup className={cn("w-full", className)}>
      <InputGroupAddon align="inline-start">
        <InputGroupText>£</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput
        aria-invalid={invalid || undefined}
        aria-label={ariaLabel}
        className="tabular-nums"
        disabled={disabled}
        id={id}
        inputMode="decimal"
        onBlur={() => setDraft(null)}
        onChange={(event) => {
          const next = event.target.value
          setDraft(next)
          const parsed = parsePounds(next, allowNegative)
          if (parsed !== undefined) onValueChange(parsed)
        }}
        onFocus={() => setDraft(penceToEditableText(value))}
        placeholder={placeholder}
        size={size}
        value={text}
      />
      {suffix && (
        <InputGroupAddon align="inline-end">
          <InputGroupText>{suffix}</InputGroupText>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}
