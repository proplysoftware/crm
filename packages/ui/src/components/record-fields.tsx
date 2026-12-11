"use client"

import { useId } from "react"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Textarea } from "@proply/ui/components/textarea"
import {
  AppraisalOptionSelect,
  type AppraisalOption,
} from "@proply/ui/components/appraisal-option-select"

export interface RecordField {
  id: string
  label: string
  type?: "text" | "date" | "email" | "amount" | "textarea" | "checkbox"
  options?: readonly AppraisalOption<string>[]
  required?: boolean
  initial?: string | null
}
export interface RecordFieldsProps {
  fields: readonly RecordField[]
  values: ReadonlyMap<string, string>
  onChange: (field: string, value: string) => void
}
export function RecordFields({ fields, values, onChange }: RecordFieldsProps) {
  const prefix = useId()
  return fields.map((field) => {
    const id = prefix + field.id
    const value = values.get(field.id) ?? field.initial ?? ""
    const update = (next: string) => onChange(field.id, next)
    if (field.type === "checkbox")
      return (
        <Field key={id}>
          <FieldLabel className="flex items-center gap-2">
            <Checkbox checked={value === "true"} onCheckedChange={(next) => update(String(next))} />
            {field.label}
          </FieldLabel>
        </Field>
      )
    return (
      <Field key={id}>
        <FieldLabel htmlFor={id}>
          {field.label}
          {field.required ? " *" : ""}
        </FieldLabel>
        {field.options ? (
          <AppraisalOptionSelect
            id={id}
            options={field.options}
            value={value || null}
            clearLabel={field.required ? undefined : "None"}
            onValueChange={(v) => update(v ?? "")}
          />
        ) : field.type === "textarea" ? (
          <Textarea
            id={id}
            value={value}
            required={field.required}
            onChange={(e) => update(e.target.value)}
          />
        ) : (
          <Input
            id={id}
            type={field.type === "amount" ? "text" : field.type}
            inputMode={field.type === "amount" ? "decimal" : undefined}
            required={field.required}
            value={value}
            onChange={(e) => update(e.target.value)}
          />
        )}
      </Field>
    )
  })
}
