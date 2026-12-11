import { useState } from "react"
import { FileSignatureIcon } from "lucide-react"
import {
  DocumentCategory,
  EnvelopeCommand,
  limits,
  Routing,
  SignRole,
  type FileKind,
} from "@proply/contracts/accounting"
import {
  ActionForm,
  ActionPanel,
  TextField,
  ChoiceField,
  NoteField,
} from "@proply/ui/components/action-form"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { PageHeader } from "@proply/ui/components/page-header"
import { Input } from "@proply/ui/components/input"
import { savePdf } from "@proply/ui/lib/pdf"
import { accounts, field, options, title, useDesk, validate } from "./accounting-desk"

async function source(form: FormData) {
  const pdf = form.get("file")
  if (!(pdf instanceof File) || !pdf.size || Math.ceil(pdf.size / 3) * 4 > limits.pdf)
    throw new Error("Choose a PDF of up to 6 MB.")
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("error", () => reject(new Error("Could not read that PDF.")))
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""))
    reader.readAsDataURL(pdf)
  })
}
export function DocumentsVaultScreen({ branchId: initial }: { branchId?: string }) {
  const { view, branchId, branches, select, status, save } = useDesk("document", initial, (id) =>
    accounts((c) => c.EnvelopeList({ branchId: id })),
  )
  const [category, setCategory] = useState<typeof DocumentCategory.Type>("general")
  const [count, setCount] = useState(1)
  const [query, setQuery] = useState("")
  const send = (value: unknown) => {
    const command = validate(EnvelopeCommand, value)
    return save(() => accounts((c) => c.EnvelopePost({ command }), command.idempotencyKey))
  }
  const download = async (envelopeId: string, kind: FileKind) => {
    const file = await accounts((c) => c.EnvelopeFile({ branchId, envelopeId, kind }))
    savePdf({ ...file, title: file.title + " - " + kind })
  }
  const envelopes = view?.envelopes.filter((e) =>
    [e.title, e.linkedEntityId, e.id, e.status, ...e.signers.map((s) => s.name)].some((text) =>
      text.toLowerCase().includes(query.toLowerCase()),
    ),
  )
  return (
    <div className="flex min-h-full flex-col gap-5 p-5 sm:p-6">
      <PageHeader
        title="Document vault"
        description="Prepare private PDFs, track invitations and download the signed record."
        actions={
          <AppraisalOptionSelect
            aria-label="Branch"
            value={branchId}
            options={branches}
            onValueChange={select}
          />
        }
      />
      {status && <p role="status">{status}</p>}
      {view && (
        <div key={branchId} className="grid gap-5">
          {!view.enabled && (
            <p role="alert" className="rounded-lg border p-4 text-sm">
              Private storage is unavailable. Uploads and downloads are disabled.
            </p>
          )}
          {!view.emailEnabled && (
            <p className="text-sm text-muted-foreground">
              Configure email delivery to invite signers.
            </p>
          )}
          {view.enabled && (
            <ActionPanel title="New signature request">
              <ActionForm
                label="Create draft"
                onSubmit={async (form, idempotencyKey) => {
                  const routingMode = field(form, "mode")
                  const signers = Array.from({ length: count }, (_, i) => ({
                    name: field(form, "name" + i),
                    email: field(form, "email" + i),
                    role: field(form, "role" + i),
                    signOrder: routingMode === "parallel" ? 1 : Number(field(form, "order" + i)),
                  }))
                  await send({
                    action: "create",
                    branchId,
                    idempotencyKey,
                    draft: {
                      pdf: await source(form),
                      title: field(form, "title"),
                      category: field(form, "category"),
                      linkedEntityId: field(form, "link"),
                      routingMode,
                      signers,
                    },
                  })
                  setCount(1)
                }}
              >
                <TextField name="title" label="Document title" maxLength={limits.label} />
                <TextField
                  name="file"
                  label="PDF up to 6 MB"
                  type="file"
                  accept="application/pdf"
                />
                <ChoiceField
                  options={options(DocumentCategory.literals)}
                  name="category"
                  label="Document type"
                  selected={category}
                  onSelect={setCategory}
                />
                <TextField
                  name="link"
                  label="Linked record ID"
                  placeholder="Tenancy, instruction or case ID"
                />
                {category === "landlord_works_authority" && (
                  <p className="col-span-full text-xs text-muted-foreground">
                    Link the maintenance issue or pending quote ID. Use the landlord email on file.
                    A manager must review the signed amount before authorising work.
                  </p>
                )}
                <ChoiceField options={options(Routing.literals)} name="mode" label="Routing" />
                <p className="text-xs text-muted-foreground">
                  Parallel sends to everyone together. Sequential sends in order, with the same
                  number for people signing together.
                </p>
                {Array.from({ length: count }, (_, i) => (
                  <div
                    key={i}
                    className="col-span-full grid gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_6rem]"
                  >
                    <TextField
                      name={"name" + i}
                      label={"Signer " + (i + 1)}
                      maxLength={limits.label}
                    />
                    <TextField name={"email" + i} label="Email" type="email" />
                    <ChoiceField
                      options={options(SignRole.literals)}
                      name={"role" + i}
                      label="Role"
                    />
                    <TextField
                      name={"order" + i}
                      type="number"
                      defaultValue={i + 1}
                      min={1}
                      max={limits.signers}
                      label="Order"
                    />
                  </div>
                ))}
                <div className="col-span-full flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCount((n) => n + 1)}
                    disabled={count >= limits.signers}
                  >
                    Add signer
                  </Button>
                  {count > 1 && (
                    <Button type="button" variant="ghost" onClick={() => setCount((n) => n - 1)}>
                      Remove last
                    </Button>
                  )}
                </div>
              </ActionForm>
            </ActionPanel>
          )}
          <Input
            type="search"
            aria-label="Find a document"
            placeholder="Search by document, record ID, name or status"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!envelopes?.length && (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              {query ? "No matching documents." : "No signature requests for this branch."}
            </p>
          )}
          {envelopes?.map((e) => (
            <article
              key={e.id}
              className="grid min-w-0 gap-4 rounded-xl border bg-card p-5 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <FileSignatureIcon className="size-5 text-muted-foreground" />
                <h2 className="break-words font-semibold">{e.title}</h2>
                <Badge variant={e.ready ? "success" : "secondary"}>
                  {e.status === "completed" && !e.ready ? "Preparing signed copy" : title(e.status)}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                <span>{title(e.category)}</span>
                <span>Linked to {e.linkedEntityId}</span>
                <span>{title(e.routingMode)}</span>
                <span>{new Date(e.createdAt).toLocaleString("en-GB")}</span>
                {e.expiresAt && e.status === "in_progress" && (
                  <span>Expires {new Date(e.expiresAt).toLocaleString("en-GB")}</span>
                )}
              </div>
              <p className="break-all font-mono text-xs">Envelope {e.id}</p>
              <ul className="divide-y">
                {e.signers.map((s) => (
                  <li key={s.email} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
                    <span className="font-medium">
                      {e.routingMode === "sequential" && s.signOrder + ". "}
                      {s.name}
                    </span>
                    <span className="text-muted-foreground">{title(s.role)}</span>
                    <span className="break-all text-muted-foreground">{s.email}</span>
                    <Badge
                      variant={s.status === "signed" ? "success" : "outline"}
                      className="ml-auto"
                    >
                      {title(s.status)}
                    </Badge>
                  </li>
                ))}
              </ul>
              {e.reason && <p>{e.reason}</p>}
              {e.work && (
                <Badge variant={e.work.resultId ? "success" : "warning"}>
                  {e.work.resultId
                    ? "Applied to " + e.work.resultId
                    : "Signed copy ready, linked record pending"}
                </Badge>
              )}
              {e.failure && (
                <p role="alert" className="text-destructive">
                  {e.failure}
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                {(["source", "signed", "certificate"] as const)
                  .filter((kind) => kind === "source" || e.ready)
                  .map((kind) => (
                    <ActionForm
                      key={kind}
                      disabled={!view.enabled}
                      compact
                      success=""
                      label={"Download " + title(kind)}
                      onSubmit={() => download(e.id, kind)}
                    />
                  ))}
                {(e.status === "created" || e.status === "in_progress") && (
                  <ActionForm
                    compact
                    disabled={!view.enabled || !view.emailEnabled}
                    label={e.status === "created" ? "Send invitations" : "Send fresh links"}
                    success="Queued"
                    onSubmit={(_, idempotencyKey) =>
                      send({
                        action: e.status === "created" ? "send" : "remind",
                        idempotencyKey,
                        branchId,
                        envelopeId: e.id,
                      })
                    }
                  />
                )}
              </div>
              {(e.status === "created" || e.status === "in_progress") && (
                <ActionPanel title="Void request">
                  <ActionForm
                    label="Revoke all links"
                    destructive
                    onSubmit={(f, idempotencyKey) =>
                      send({
                        action: "void",
                        branchId,
                        idempotencyKey,
                        envelopeId: e.id,
                        reason: field(f, "reason"),
                      })
                    }
                  >
                    <NoteField name="reason" label="Reason for voiding this request" />
                  </ActionForm>
                </ActionPanel>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
