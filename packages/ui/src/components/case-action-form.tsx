"use client"
import { useId, type FormEvent, type ReactNode } from "react"
import { Button } from "./button"
import { Checkbox } from "./checkbox"
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "./dialog"
import { Field, FieldLabel } from "./field"
import { Input } from "./input"
import { Textarea } from "./textarea"
import { ErrorAlert } from "./instruction-error-alert"
import { Select, SelectTrigger, SelectValue, SelectItem, SelectPopup } from "./select"

export interface CaseField {
  name: string
  label: string
  control?:
    | "text"
    | "notes"
    | "date"
    | "integer"
    | "money"
    | "list"
    | "select"
    | "check"
    | "checks"
    | "email"
    | "file"
  optional?: boolean
  value?: string
  options?: readonly { value: string; label: string }[]
  checked?: readonly string[]
  full?: boolean
}
export interface CaseActionFormProps {
  title: string
  description?: string
  fields: readonly CaseField[]
  children?: ReactNode
  pending: boolean
  error?: string
  submitLabel: string
  onCancel: () => void
  onSubmit: (values: FormData) => void
}
function CaseControl({ field }: { field: CaseField }) {
  const id = useId()
  const { name, label, control, value, options } = field
  const required = !field.optional
  if (control === "checks")
    return (
      <fieldset className="col-span-full grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">{label}</legend>
        {options?.map((option) => (
          <label key={option.value} className="flex items-center gap-2 text-sm">
            <Checkbox
              name={name}
              value={option.value}
              defaultChecked={field.checked?.includes(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
    )
  if (control === "check")
    return (
      <label className="flex items-center gap-2 text-sm">
        <Checkbox name={name} required={required} />
        {label}
      </label>
    )
  const inputType =
    control === "integer"
      ? "number"
      : control === "date" || control === "email" || control === "file"
        ? control
        : "text"
  return (
    <Field
      className={field.full || control === "notes" || control === "file" ? "col-span-full" : ""}
    >
      <FieldLabel htmlFor={id}>
        {label}
        {field.optional && <span className="text-muted-foreground font-normal">Optional</span>}
      </FieldLabel>
      {control === "select" ? (
        <Select name={name} defaultValue={value ?? null} items={options} required={required}>
          <SelectTrigger className="w-full" id={id}>
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectPopup>
            {options?.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : control === "notes" ? (
        <Textarea id={id} name={name} required={required} defaultValue={value} maxLength={500} />
      ) : (
        <Input
          id={id}
          name={name}
          type={inputType}
          nativeInput
          required={required}
          defaultValue={value}
          min={control === "integer" ? 0 : undefined}
          step={control === "integer" ? 1 : undefined}
          inputMode={control === "money" ? "decimal" : undefined}
          pattern={control === "money" ? "[0-9]+([.][0-9]{1,2})?" : undefined}
          placeholder={
            control === "money" ? "0.00" : control === "list" ? "Separate with commas" : undefined
          }
          accept={control === "file" ? "image/png,image/jpeg,application/pdf" : undefined}
        />
      )}
    </Field>
  )
}
export function CaseActionForm({
  title,
  description,
  fields,
  children,
  pending,
  error,
  submitLabel,
  onCancel,
  onSubmit,
}: CaseActionFormProps) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!pending) onSubmit(new FormData(event.currentTarget))
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onCancel()
      }}
    >
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <DialogPanel className="grid gap-4 overflow-y-auto sm:grid-cols-2">
            {children && <div className="col-span-full">{children}</div>}
            {fields.map((field) => (
              <CaseControl key={field.name} field={field} />
            ))}
          </DialogPanel>
          <DialogFooter className="flex-wrap">
            {error && <ErrorAlert className="basis-full" title={error} />}
            <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}
