import { useId, useRef, useState, type ReactNode } from "react"
import {
  Hazard,
  Priority,
  Line,
  REPAIR_LIMITS,
  Upload,
  type RepairAction,
  type Receipt,
  type DocumentRef,
  type Message,
} from "@proply/contracts/maintenance"
import { Button } from "./button"
import { Badge } from "./badge"
import { Card, CardHeader, CardTitle, CardPanel, CardDescription } from "./card"
import { Input } from "./input"
import { Checkbox } from "./checkbox"
import { Textarea } from "./textarea"
import { Select, SelectPopup, SelectItem, SelectValue, SelectTrigger } from "./select"

export type Change = (action: RepairAction, key: string) => Promise<Receipt>
export type Download = (id: string) => Promise<Upload>
export type Choice = { id: string; name: string }
export const human = (value: string) =>
  value.replaceAll(/[_-]/g, " ").replace(/^./, (s) => s.toUpperCase())
export const display = (items: readonly Choice[], id: string | null) =>
  items.find((item) => item.id === id)?.name ?? id ?? "Unassigned"
export const decimal = (n?: number | null) =>
  n == null ? "" : (n / REPAIR_LIMITS.percent).toFixed(2)
export const gbp = (pence: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(
    pence / REPAIR_LIMITS.percent,
  )
export const when = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  })
export const value = (form: FormData, name: string) => String(form.get(name) ?? "").trim()
export const optionalValue = (form: FormData, name: string) => value(form, name) || null
export function choice<const T extends string>(
  f: FormData,
  name: string,
  allowed: readonly T[],
): T {
  const match = allowed.find((item) => item === value(f, name))
  if (!match) throw new Error("Choose a valid " + human(name).toLowerCase() + ".")
  return match
}
export function amount(f: FormData, name: string) {
  const raw = value(f, name)
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw))
    throw new Error("Enter a positive amount with up to two decimal places.")
  const [whole, fraction = ""] = raw.split(".")
  return Number(
    BigInt(whole ?? "0") * BigInt(REPAIR_LIMITS.percent) + BigInt(fraction.padEnd(2, "0")),
  )
}
export const maybeAmount = (f: FormData, name: string) =>
  optionalValue(f, name) ? amount(f, name) : null
export const instant = (f: FormData, name: string) => {
  const raw = value(f, name)
  const d = new Date(raw)
  if (!Number.isFinite(d.getTime()) || d.getHours() !== Number(raw.slice(11, 13)))
    throw new Error("Choose a valid time in your local time zone.")
  return d.toISOString()
}
export function Section({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {hint && <CardDescription>{hint}</CardDescription>}
      </CardHeader>
      <CardPanel className="grid min-w-0 gap-4 text-sm">{children}</CardPanel>
    </Card>
  )
}
export function Expand({
  title,
  children,
  open,
}: {
  title: string
  children: ReactNode
  open?: boolean
}) {
  return (
    <details className="min-w-0 border-t pt-3 first:border-0 first:pt-0" open={open}>
      <summary className="cursor-pointer font-medium hover:text-primary">{title}</summary>
      <div className="mt-4 grid min-w-0 gap-4">{children}</div>
    </details>
  )
}
export function RepairState({
  busy,
  retry,
  children,
}: {
  busy?: boolean
  retry?: () => unknown
  children?: ReactNode
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-xl border p-5 text-muted-foreground text-sm"
      role={busy ? "status" : "alert"}
    >
      {busy ? "Loading repairs…" : children}
      {!busy && retry && (
        <Button variant="outline" onClick={() => void retry()}>
          Try again
        </Button>
      )}
    </div>
  )
}
export function ActionForm({
  submit,
  label,
  children,
  secondary,
  success = "Saved",
  reset = false,
}: {
  submit: (f: FormData, key: string) => Promise<unknown>
  label: string
  children?: ReactNode
  secondary?: boolean
  success?: string
  reset?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const key = useRef<string | null>(null)
  const clear = () => {
    key.current = null
    setSaved(false)
    setError("")
  }
  return (
    <form
      className="grid min-w-0 gap-3"
      onChange={clear}
      onSubmit={async (event) => {
        event.preventDefault()
        if (busy) return
        const form = event.currentTarget
        const data = new FormData(form)
        key.current ??= crypto.randomUUID()
        setBusy(true)
        setError("")
        setSaved(false)
        try {
          await submit(data, key.current)
          key.current = null
          if (reset) form.reset()
          setSaved(true)
        } catch (e) {
          setError(
            e instanceof Error && (!("_tag" in e) || e["_tag"] === "RepairError")
              ? e.message
              : "Could not save this change. Check your access and try again.",
          )
        } finally {
          setBusy(false)
        }
      }}
    >
      {children && (
        <fieldset disabled={busy} className="grid min-w-0 gap-3">
          {children}
        </fieldset>
      )}
      {error && (
        <p className="text-destructive-foreground text-sm" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy} variant={secondary ? "outline" : "default"}>
          {busy ? "Working…" : label}
        </Button>
        {saved && success && (
          <span role="status" className="text-muted-foreground text-xs">
            {success}
          </span>
        )}
      </div>
    </form>
  )
}
export function Field({
  name,
  label,
  type = "text",
  initial,
  optional = false,
  accept,
  placeholder,
}: {
  name: string
  label: string
  type?: string
  initial?: string | null
  optional?: boolean
  accept?: string
  placeholder?: string
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm">
      <span>{label}</span>
      {type === "textarea" ? (
        <Textarea name={name} required={!optional} defaultValue={initial ?? ""} maxLength={4000} />
      ) : (
        <Input
          nativeInput
          type={type === "decimal" ? "text" : type}
          name={name}
          required={!optional}
          inputMode={type === "decimal" ? "decimal" : undefined}
          maxLength={type === "password" ? undefined : 200}
          defaultValue={initial ?? undefined}
          accept={accept}
          placeholder={placeholder ?? (type === "decimal" ? "0.00" : undefined)}
        />
      )}
    </label>
  )
}
export function Pick({
  name,
  label,
  items,
  initial,
  optional = false,
  onChange,
}: {
  name: string
  label: string
  items: readonly (Choice | string)[]
  initial?: string | null
  optional?: boolean
  onChange?: (v: string) => void
}) {
  const id = useId()
  const options = items.map((i) =>
    typeof i === "string" ? { value: i, label: human(i) } : { value: i.id, label: i.name },
  )
  if (optional) options.unshift({ value: "", label: "None" })
  return (
    <div className="grid min-w-0 gap-1.5 text-sm">
      <span id={id}>{label}</span>
      <Select
        name={name}
        items={options}
        defaultValue={initial ?? (optional ? "" : null)}
        required={!optional}
        onValueChange={(v) => onChange?.(v ?? "")}
      >
        <SelectTrigger aria-labelledby={id} className="w-full min-w-0">
          <SelectValue placeholder="Select…" />
        </SelectTrigger>
        <SelectPopup>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  )
}
export function Check({
  name,
  label,
  checked,
  required,
}: {
  name: string
  label: string
  checked?: boolean
  required?: boolean
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox name={name} defaultChecked={checked} required={required} />
      {label}
    </label>
  )
}
export function Attachment({
  optional = false,
  label = "Evidence",
  type = "all",
}: {
  optional?: boolean
  label?: string
  type?: "pdf" | "image" | "all"
}) {
  const accept =
    type === "pdf"
      ? "application/pdf"
      : type === "image"
        ? "image/jpeg,image/png"
        : Upload.fields.mediaType.literals.join(",")
  return (
    <Field
      name="file"
      type="file"
      label={label + " (up to 5 MB)"}
      optional={optional}
      accept={accept}
    />
  )
}
export async function attachment(f: FormData): Promise<Upload> {
  const file = f.get("file")
  if (!(file instanceof File) || !file.size || file.size > REPAIR_LIMITS.attachmentBytes)
    throw new Error("Choose a file up to 5 MB.")
  const mediaType = Upload.fields.mediaType.literals.find((v) => v === file.type)
  if (!mediaType) throw new Error("Choose a PDF, JPEG or PNG.")
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""), {
      once: true,
    })
    reader.addEventListener("error", () => reject(new Error("The file could not be read.")), {
      once: true,
    })
    reader.readAsDataURL(file)
  })
  return { mediaType, content, name: file.name }
}
export async function maybeAttachment(f: FormData) {
  const file = f.get("file")
  return file instanceof File && file.name ? attachment(f) : null
}
export function Documents({
  files,
  download,
}: {
  files: readonly DocumentRef[]
  download: Download
}) {
  return files.map((file) => (
    <ActionForm
      key={file.id}
      label={"Download " + file.name}
      success=""
      secondary
      submit={async () => {
        const data = await download(file.id)
        const bytes = Uint8Array.from(atob(data.content), (s) => s.charCodeAt(0))
        const link = document.createElement("a")
        link.download = data.name
        link.href = URL.createObjectURL(new Blob([bytes], { type: data.mediaType }))
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 0)
      }}
    />
  ))
}
export function IssueFields() {
  return (
    <>
      <Field name="title" label="Title" />
      <Field name="description" label="What needs repairing?" type="textarea" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Pick name="priority" label="Priority" items={Priority.literals} initial="routine_normal" />
        <Pick name="hazard" label="Hazard" items={Hazard.literals} initial="none" />
      </div>
    </>
  )
}
export const details = (f: FormData) => ({
  title: value(f, "title"),
  description: value(f, "description"),
  priority: choice(f, "priority", Priority.literals),
  hazard: choice(f, "hazard", Hazard.literals),
})
export function Lines() {
  const [count, setCount] = useState(1)
  return (
    <>
      {Array.from({ length: count }, (_, n) => (
        <div key={n} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          <Field label={"Item " + (n + 1)} name="item" />
          <Pick label="Type" name="kind" items={Line.fields.kind.literals} initial="labour" />
          <Field label="Net (£)" name="net" type="decimal" />
          <Pick
            name="vat"
            label="VAT (%)"
            items={Line.fields.vat.literals.map(String)}
            initial="20"
          />
        </div>
      ))}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={count >= REPAIR_LIMITS.lines}
          onClick={() => setCount(count + 1)}
        >
          Add item
        </Button>
        {count > 1 && (
          <Button type="button" variant="ghost" onClick={() => setCount(count - 1)}>
            Remove last
          </Button>
        )}
      </div>
    </>
  )
}
export function lines(f: FormData) {
  return f.getAll("item").map((item, n) => {
    const row = new FormData()
    for (const field of ["kind", "net", "vat"]) row.set(field, String(f.getAll(field)[n]))
    const vat = Line.fields.vat.literals.find((v) => String(v) === value(row, "vat"))
    if (vat === undefined) throw new Error("Check the VAT rate.")
    return {
      kind: choice(row, "kind", Line.fields.kind.literals),
      description: String(item).trim(),
      netPence: amount(row, "net"),
      vat,
    }
  })
}
export function Messages({ items }: { items: readonly Message[] }) {
  return (
    <div className="grid gap-3">
      {items.map((m, n) => (
        <div key={m.at + n} className="grid gap-1 border-l-2 pl-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{human(m.audience)}</Badge>
            <time className="text-muted-foreground text-xs">{when(m.at)}</time>
          </div>
          <p className="whitespace-pre-wrap break-words">{m.body}</p>
        </div>
      ))}
    </div>
  )
}
export function QuoteForm({ change, id }: { change: Change; id: string }) {
  return (
    <ActionForm
      label="Submit quote"
      submit={(f, key) => change({ _tag: "submitQuote", quoteId: id, lines: lines(f) }, key)}
    >
      <Lines />
    </ActionForm>
  )
}
export function Decision({ change, id }: { change: Change; id: string }) {
  const choices = ["approve", "reject", "alternative"] as const
  return (
    <ActionForm
      label="Record decision"
      submit={(f, key) =>
        change({ _tag: "decide", quoteId: id, decision: choice(f, "decision", choices) }, key)
      }
    >
      <Pick
        label="Decision"
        name="decision"
        items={choices.map((decision) => ({
          id: decision,
          name:
            decision === "approve"
              ? "Approve and instruct"
              : decision === "alternative"
                ? "Request a different quote"
                : "Decline",
        }))}
      />
    </ActionForm>
  )
}
