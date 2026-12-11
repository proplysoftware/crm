import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { signingClient } from "@proply/client/accounting"
import {
  SignatureConsent,
  limits,
  type SignedFile,
  type SigningPage,
} from "@proply/contracts/accounting"
import { PdfViewer } from "@proply/ui/components/pdf-viewer"
import {
  ActionForm,
  ActionPanel,
  TextField,
  CheckField,
  NoteField,
} from "@proply/ui/components/action-form"
import { Badge } from "@proply/ui/components/badge"
import { apiOrigin } from "../lib/rpc"
import { OwnerPrivacyMeta, useDocumentTitle } from "./owner-common"

interface Props {
  token: string
  copy: boolean
  invoice?: boolean
}
export function SigningScreen({ token, copy, invoice }: Props) {
  useDocumentTitle(invoice ? "Your invoice" : copy ? "Your signed document" : "Review and sign")
  const api = useMemo(() => signingClient(apiOrigin, token), [token])
  const [result, setResult] = useState("")
  const [nonce] = useState(() => crypto.randomUUID())
  const { data, error, isPending } = useQuery<SignedFile | SigningPage>({
    queryKey: ["private-document", nonce],
    queryFn: invoice ? api.invoice : copy ? api.copy : api.read,
    enabled: !result,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  })
  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col gap-6 px-5 py-8 sm:py-12">
      <OwnerPrivacyMeta />
      <header className="flex items-center justify-between gap-4 border-b pb-4">
        <span className="text-lg font-semibold tracking-tight">Proply</span>
        <Badge variant="outline">
          {invoice ? "Invoice" : copy ? "Signed copy" : "Private invitation"}
        </Badge>
      </header>
      {result ? (
        <h1 role="status" className="text-xl font-semibold">
          {result}
        </h1>
      ) : error ? (
        <section role="alert" className="space-y-3">
          <h1 className="text-xl font-semibold">Document unavailable</h1>
          <p>{error.message}</p>
          <p>Use the most recent invitation or contact the sender.</p>
        </section>
      ) : isPending ? (
        <p role="status">Opening your document…</p>
      ) : (
        <>
          <PdfViewer title={data.title} pdf={data.pdf} />
          {"name" in data && (
            <>
              <section className="space-y-2 rounded-xl border bg-card p-5">
                <h2 className="text-lg font-semibold">Sign as {data.name}</h2>
                <p className="text-sm text-muted-foreground">
                  Invited as {data.role}. This link expires on{" "}
                  {new Date(data.expiresAt).toLocaleString("en-GB")}.
                </p>
                <ActionForm
                  label="Sign document"
                  onSubmit={async (form, key) => {
                    if (!form.has("consent")) throw new Error("Confirm consent before signing.")
                    await api.submit(
                      {
                        action: "sign",
                        signature: String(form.get("name")).trim(),
                        consent: true,
                        documentHash: data.sha256,
                      },
                      key,
                    )
                    setResult("Signature recorded. You’ll receive a copy when everyone has signed.")
                  }}
                >
                  <TextField
                    name="name"
                    label="Type your full name as shown"
                    autoComplete="name"
                    maxLength={limits.label}
                  />
                  <CheckField name="consent" label={SignatureConsent} required />
                </ActionForm>
              </section>
              <ActionPanel title="Decline to sign">
                <ActionForm
                  label="Decline document"
                  destructive
                  onSubmit={async (form, key) => {
                    await api.submit(
                      { action: "decline", reason: String(form.get("reason")).trim() },
                      key,
                    )
                    setResult("You declined the document. Signing has stopped for everyone.")
                  }}
                >
                  <NoteField name="reason" label="Tell the sender why you are declining" />
                </ActionForm>
              </ActionPanel>
            </>
          )}
          <p className="break-all font-mono text-xs text-muted-foreground">SHA-256 {data.sha256}</p>
        </>
      )}
    </main>
  )
}
