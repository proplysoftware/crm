"use client"

import type React from "react"
import {
  AppraisalOptionSelect,
  type AppraisalOption,
} from "@proply/ui/components/appraisal-option-select"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import {
  ActionDialog,
  type ActionDialogProps,
} from "@proply/ui/components/instruction-action-dialog"
import { Textarea } from "@proply/ui/components/textarea"
import { cn } from "@proply/ui/lib/utils"

export interface ActionField {
  readonly name: string
  readonly label: string
  readonly type:
    | "file"
    | "date"
    | "text"
    | "money"
    | "integer"
    | "checkbox"
    | "select"
    | "textarea"
    | "search"
    | "button"
  readonly options?: readonly AppraisalOption<string>[]
  readonly optional?: boolean
  readonly wide?: boolean
  readonly hint?: string
  readonly disabled?: boolean
}
export interface ActionFieldsProps extends Omit<ActionDialogProps, "children"> {
  readonly fields: readonly ActionField[]
  readonly values: ReadonlyMap<string, string>
  readonly onFile?: (name: string, file: File | null) => void
  readonly onChange: (name: string, value: string) => void
}
export function ActionFieldsDialog({
  fields,
  values,
  onChange,
  onFile,
  ...dialog
}: ActionFieldsProps): React.ReactElement {
  return (
    <ActionDialog {...dialog} className="sm:max-w-2xl">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(({ name, label, type, options, optional, wide, hint, disabled }) => {
          const value = values.get(name) ?? ""
          const id = "action-" + name
          const locked = dialog.pending || disabled
          const change = (next: string) => onChange(name, next)
          if (type === "button")
            return (
              <Button
                className="justify-self-start"
                disabled={locked}
                key={name}
                onClick={() => change("")}
                size="sm"
                type="button"
                variant="outline"
              >
                {label}
              </Button>
            )
          return (
            <Field className={cn("min-w-0", wide && "sm:col-span-2")} key={name}>
              {type === "checkbox" ? (
                <FieldLabel>
                  <Checkbox
                    checked={value === "yes"}
                    disabled={locked}
                    id={id}
                    onCheckedChange={(v) => change(v ? "yes" : "")}
                  />
                  {label}
                </FieldLabel>
              ) : (
                <>
                  <FieldLabel htmlFor={id}>
                    {label}
                    {optional && type !== "search" && (
                      <span className="font-normal text-muted-foreground">Optional</span>
                    )}
                  </FieldLabel>
                  {type === "file" ? (
                    <Input
                      accept="application/pdf"
                      disabled={locked}
                      id={id}
                      onChange={(e) => onFile?.(name, e.target.files?.item(0) ?? null)}
                      type="file"
                    />
                  ) : type === "select" ? (
                    <AppraisalOptionSelect
                      clearLabel={optional ? "Clear" : undefined}
                      disabled={locked}
                      id={id}
                      onValueChange={(v) => change(v ?? "")}
                      options={options ?? []}
                      value={value || null}
                    />
                  ) : type === "textarea" ? (
                    <Textarea
                      disabled={locked}
                      id={id}
                      onChange={(e) => change(e.target.value)}
                      value={value}
                    />
                  ) : (
                    <Input
                      autoComplete="off"
                      disabled={locked}
                      id={id}
                      inputMode={
                        type === "money" ? "decimal" : type === "integer" ? "numeric" : undefined
                      }
                      onChange={(e) => change(e.target.value)}
                      placeholder={type === "money" ? "0.00" : undefined}
                      type={type === "date" || type === "search" ? type : "text"}
                      value={value}
                    />
                  )}
                </>
              )}
              {hint && <FieldDescription>{hint}</FieldDescription>}
            </Field>
          )
        })}
      </div>
    </ActionDialog>
  )
}
