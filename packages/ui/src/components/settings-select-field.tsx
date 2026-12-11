"use client"

import type React from "react"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { cn } from "@proply/ui/lib/utils"

export interface SelectFieldOption<V extends string> {
  value: V
  label: string
  disabled?: boolean
}

export interface SelectFieldProps<V extends string> {
  label: string
  value: V
  options: ReadonlyArray<SelectFieldOption<V>>
  onValueChange: (value: V) => void
  description?: React.ReactNode
  hideLabel?: boolean
  disabled?: boolean
  size?: "sm" | "default"
  className?: string
}

export function SelectField<V extends string>({
  label,
  value,
  options,
  onValueChange,
  description,
  hideLabel = false,
  disabled = false,
  size = "default",
  className,
}: SelectFieldProps<V>): React.ReactElement {
  const selected = options.find((option) => option.value === value)
  return (
    <Field className={className}>
      <FieldLabel className={cn(hideLabel && "sr-only")}>{label}</FieldLabel>
      <Select
        disabled={disabled}
        onValueChange={(next) => {
          const match = options.find((option) => option.value === next)
          if (match) onValueChange(match.value)
        }}
        value={value}
      >
        <SelectTrigger size={size}>
          <SelectValue>{selected?.label ?? label}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {options.map((option) => (
            <SelectItem disabled={option.disabled} key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {description && <FieldDescription>{description}</FieldDescription>}
    </Field>
  )
}
