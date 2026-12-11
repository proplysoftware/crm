"use client"

import { useId } from "react"
import type React from "react"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Radio, RadioGroup } from "@proply/ui/components/radio-group"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { cn } from "@proply/ui/lib/utils"

export interface OwnerChoiceOption<Value extends string> {
  value: Value
  label: string
  description?: string
}

export interface OwnerChoiceGroupProps<Value extends string> {
  legend: React.ReactNode
  description?: React.ReactNode
  options: ReadonlyArray<OwnerChoiceOption<Value>>
  value: Value | null
  onValueChange: (value: Value) => void
  columns?: 1 | 2 | 4
  disabled?: boolean
  className?: string
}

export function OwnerChoiceGroup<Value extends string>({
  legend,
  description,
  options,
  value,
  onValueChange,
  columns = 1,
  disabled,
  className,
}: OwnerChoiceGroupProps<Value>): React.ReactElement {
  const legendId = useId()
  const descriptionId = useId()
  return (
    <div className={cn("flex flex-col gap-2", className)} data-slot="owner-choice-group">
      <div className="flex flex-col gap-1">
        <p className="font-medium text-base/5 sm:text-sm/4" id={legendId}>
          {legend}
        </p>
        {description ? (
          <p className="text-muted-foreground text-xs" id={descriptionId}>
            {description}
          </p>
        ) : null}
      </div>
      <RadioGroup
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={legendId}
        className={cn(
          "grid grid-cols-1 gap-2",
          columns === 2 && "sm:grid-cols-2",
          columns === 4 && "sm:grid-cols-2 md:grid-cols-4",
        )}
        disabled={disabled}
        onValueChange={(next) => {
          const match = options.find((option) => option.value === next)
          if (match) onValueChange(match.value)
        }}
        value={value ?? null}
      >
        {options.map((option) => (
          <label
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border bg-background px-3 py-2.5 transition-colors hover:bg-accent/50 has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary/60 has-data-checked:bg-primary/4 has-data-disabled:cursor-not-allowed has-data-disabled:opacity-64"
            key={option.value}
          >
            <Radio className="mt-0.5" value={option.value} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium text-sm">{option.label}</span>
              {option.description ? (
                <span className="text-muted-foreground text-xs">{option.description}</span>
              ) : null}
            </span>
          </label>
        ))}
      </RadioGroup>
    </div>
  )
}

export interface OwnerSelectProps<Value extends string> {
  label: React.ReactNode
  placeholder: string
  description?: React.ReactNode
  options: ReadonlyArray<OwnerChoiceOption<Value>>
  value: Value | null
  onValueChange: (value: Value | null) => void
  disabled?: boolean
  className?: string
}

export function OwnerSelect<Value extends string>({
  label,
  placeholder,
  description,
  options,
  value,
  onValueChange,
  disabled,
  className,
}: OwnerSelectProps<Value>): React.ReactElement {
  return (
    <Field className={cn("w-full", className)} disabled={disabled}>
      <FieldLabel>{label}</FieldLabel>
      <Select
        items={options}
        onValueChange={(next) => {
          const match = options.find((option) => option.value === next)
          onValueChange(match ? match.value : null)
        }}
        value={value}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectPopup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  )
}
