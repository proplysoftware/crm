"use client"

import type React from "react"
import { useId } from "react"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldLabel, FieldDescription } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectPopup,
  SelectItem,
} from "@proply/ui/components/select"

export interface RecordFieldProps {
  name: string
  label: string
  kind?: "text" | "date" | "money" | "integer" | "decimal" | "check"
  optional?: boolean
  initial?: string | number | null
  hint?: string
  ticked?: boolean
  choices?: readonly { value: string; label: string }[]
  change?: (value: string) => void
}

export function RecordField({
  name,
  label,
  kind = "text",
  initial,
  ticked,
  hint,
  optional,
  choices,
  change,
}: RecordFieldProps): React.ReactElement {
  const id = useId()
  if (kind === "check")
    return (
      <Field>
        <FieldLabel htmlFor={id}>
          <Checkbox
            id={id}
            name={name}
            defaultChecked={ticked}
            onCheckedChange={(checked) => change?.(checked ? "yes" : "")}
          />
          {label}
        </FieldLabel>
        {hint && <FieldDescription>{hint}</FieldDescription>}
      </Field>
    )
  const money = kind === "money"
  const decimal = money || kind === "decimal"
  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>
        {label}
        {money ? " (£)" : ""}
        {optional && <span className="text-xs text-muted-foreground font-normal">Optional</span>}
      </FieldLabel>
      {choices ? (
        <Select
          name={name}
          items={choices}
          required={!optional}
          defaultValue={initial == null ? null : String(initial)}
          onValueChange={(value) => change?.(value ?? "")}
        >
          <SelectTrigger id={id} className="w-full min-w-0">
            <SelectValue placeholder="Choose…" />
          </SelectTrigger>
          <SelectPopup>
            {optional && <SelectItem value={null}>None</SelectItem>}
            {choices.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : (
        <Input
          id={id}
          defaultValue={initial ?? undefined}
          name={name}
          type={kind === "date" ? "date" : kind === "integer" ? "number" : "text"}
          inputMode={decimal ? "decimal" : undefined}
          pattern={money ? "[0-9]+([.][0-9]{1,2})?" : undefined}
          min={kind === "integer" ? 0 : undefined}
          step={kind === "integer" ? 1 : undefined}
          required={!optional}
          onChange={(e) => change?.(e.target.value)}
        />
      )}
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}
