"use client"
import { useId, useRef, useState, type ReactNode, type ComponentProps } from "react"
import { AppraisalOptionSelect, type AppraisalOption } from "./appraisal-option-select"
import { Button } from "./button"
import { Checkbox } from "./checkbox"
import { Input } from "./input"
import { Textarea } from "./textarea"
import { cn } from "../lib/utils"

interface FieldProps {
  label: string
  name: string
  required?: boolean
}
export function TextField({
  label,
  required = true,
  ...props
}: FieldProps & ComponentProps<typeof Input>) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <Input required={required} {...props} />
    </label>
  )
}
export function NoteField({ name, label, required = true }: FieldProps) {
  return (
    <label className="grid gap-1.5 text-sm font-medium sm:col-span-full">
      {label}
      <Textarea name={name} required={required} rows={3} />
    </label>
  )
}
export function CheckField({
  label,
  name,
  required,
  defaultChecked,
  onCheckedChange,
  checked,
  value,
}: FieldProps &
  Pick<
    ComponentProps<typeof Checkbox>,
    "defaultChecked" | "onCheckedChange" | "checked" | "value"
  >) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox
        name={name}
        required={required}
        defaultChecked={defaultChecked}
        checked={checked}
        onCheckedChange={onCheckedChange}
        value={value}
      />
      {label}
    </label>
  )
}
interface ChoiceProps<T extends string> extends FieldProps {
  options: ReadonlyArray<AppraisalOption<T>>
  initial?: T
  selected?: T
  onSelect?: (value: T) => void
}
export function ChoiceField<T extends string>({
  name,
  label,
  options,
  initial,
  selected,
  onSelect,
}: ChoiceProps<T>) {
  const id = useId()
  const [local, setLocal] = useState(initial)
  const current = selected ?? local
  const value = options.find((o) => o.value === current)?.value ?? options[0]?.value ?? null
  return (
    <div className="grid min-w-0 gap-1.5 text-sm font-medium">
      <label htmlFor={id}>{label}</label>
      <AppraisalOptionSelect
        options={options}
        value={value}
        id={id}
        disabled={!options.length}
        onValueChange={(v) => {
          if (v) {
            setLocal(v)
            onSelect?.(v)
          }
        }}
      />
      <input name={name} type="hidden" value={value ?? ""} />
    </div>
  )
}
interface ActionProps {
  label: string
  children?: ReactNode
  disabled?: boolean
  destructive?: boolean
  onSubmit: (fields: FormData, key: string) => Promise<unknown>
  compact?: boolean
  success?: string
}
export function ActionForm({
  label,
  disabled,
  children,
  onSubmit,
  destructive,
  compact,
  success = "Saved",
}: ActionProps) {
  const key = useRef<string | null>(null)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  return (
    <form
      className={cn("grid min-w-0 gap-3", !compact && "pt-2")}
      onChange={() => setDone(false)}
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy.current || disabled) return
        const form = e.currentTarget
        const fields = new FormData(form)
        key.current ??= crypto.randomUUID()
        busy.current = true
        setPending(true)
        setError("")
        setDone(false)
        try {
          await onSubmit(fields, key.current)
          key.current = null
          form.reset()
          setDone(true)
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not save. Try again.")
        } finally {
          busy.current = false
          setPending(false)
        }
      }}
    >
      <fieldset
        disabled={disabled || pending}
        className={cn("grid min-w-0 items-end gap-3", !compact && "sm:grid-cols-2")}
      >
        {children}
        <div className="col-span-full flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            size={compact ? "sm" : "default"}
            variant={destructive ? "destructive" : compact ? "outline" : "default"}
            disabled={disabled || pending}
          >
            {pending ? "Working…" : label}
          </Button>
          {done && success && (
            <span role="status" className="text-xs text-success-foreground">
              {success}
            </span>
          )}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

export function ActionPanel({
  title,
  children,
  expanded,
}: {
  title: string
  children: ReactNode
  expanded?: boolean
}) {
  return (
    <details
      className="min-w-0 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs open:space-y-3"
      open={expanded}
    >
      <summary className="cursor-pointer font-medium">{title}</summary>
      {children}
    </details>
  )
}
