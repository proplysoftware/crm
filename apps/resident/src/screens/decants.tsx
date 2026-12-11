import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Schema } from "effect"
import { makeAuthClient } from "@proply/auth/client"
import { attachment, decimalPence, humanise, messageFor, pounds } from "@proply/client/decants"
import {
  ExpenseCategory,
  Reply,
  ResidentExpense,
  ResidentOffer,
  type ResidentView,
} from "@proply/contracts/decants"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardTitle, CardHeader, CardDescription, CardPanel } from "@proply/ui/components/card"
import { CaseActionForm, type CaseField } from "@proply/ui/components/case-action-form"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { OwnerPrivacyMeta, useDocumentTitle } from "./owner-common"
import { apiOrigin, rpc } from "../lib/rpc"

const auth = makeAuthClient(apiOrigin)
const day = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "Europe/London" })
const receiptFields: CaseField[] = [
  {
    name: "category",
    label: "What did you pay for?",
    control: "select",
    full: true,
    options: ExpenseCategory.literals
      .filter((value) => value !== "accommodation")
      .map((value) => ({ label: humanise(value), value })),
  },
  { name: "amount", label: "Total paid (£)", control: "money" },
  { name: "incurredOn", label: "Last day covered", control: "date" },
  { name: "days", label: "Number of days", control: "integer", value: "1" },
  { name: "file", label: "Receipt (PDF, JPEG or PNG up to 8 MB)", control: "file" },
]
const decline: CaseField = {
  name: "reason",
  label: "Why does this arrangement not work for you?",
  control: "notes",
}
const name: CaseField = { name: "name", label: "Full name", full: true }
const value = (data: FormData, key: string) => String(data.get(key) ?? "").trim()
const tenantKey = ["decant", "resident"]
type Editor = {
  item: typeof ResidentView.Type
  mode: "receipt" | "accept" | "decline"
  key: string
}
const titles = { receipt: "Submit receipt", accept: "Accept offer", decline: "Decline offer" }
export function ResidentDecantsScreen() {
  useDocumentTitle("My accommodation")
  const session = auth.useSession()
  const account = session.data?.user
  const client = useQueryClient()
  const [editor, setEditor] = useState<Editor>()
  const [message, setMessage] = useState("")
  const list = useQuery({
    queryKey: [...tenantKey, account?.id],
    queryFn: () => rpc.decants((c) => c["residentPortal.getDecantCase"]({})),
    enabled: !!account?.emailVerified,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  const login = useMutation({
    mutationFn: async (data: FormData) => {
      const response = await auth.signIn.email({
        email: value(data, "email"),
        password: String(data.get("password") ?? ""),
      })
      if (response.error) throw new Error("Check your email and password.")
      await session.refetch()
    },
  })
  const logout = useMutation({
    mutationFn: async () => {
      const response = await auth.signOut()
      if (response.error) throw new Error("Unable to sign out.")
      client.removeQueries({ queryKey: tenantKey })
      setEditor(undefined)
      setMessage("")
      await session.refetch()
    },
  })
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      if (!editor) throw new Error("Open the case again.")
      const { item, mode, key } = editor
      const base = { id: item.id, expectedVersion: item.version, idempotencyKey: key }
      if (mode !== "receipt") {
        const request = Schema.decodeUnknownSync(ResidentOffer)({
          ...base,
          offerId: item.offer?.id,
          accepted: mode === "accept",
          reason: value(form, "reason") || null,
        })
        return rpc.decants((c) => c["residentPortal.replyToOffer"](request))
      }
      const file = form.get("file")
      if (!(file instanceof File)) throw new Error("Choose a receipt.")
      const expense = Schema.decodeUnknownSync(ResidentExpense)({
        ...base,
        category: form.get("category"),
        amountPence: decimalPence(value(form, "amount")),
        incurredOn: value(form, "incurredOn"),
        days: Number(form.get("days")),
        payee: "tenant",
        tenantReimbursement: true,
        receipt: "upload",
      })
      const upload = await attachment(item.id, file)
      const doc = await rpc.decants((c) => c["residentPortal.attachReceipt"](upload))
      return rpc.decants((c) =>
        c["residentPortal.submitDecantReceipt"]({ ...expense, receipt: doc.id }),
      )
    },
    onSuccess: async () => {
      setMessage(
        editor?.mode === "receipt"
          ? "Your receipt is with the agency for review."
          : "Your reply has been recorded.",
      )
      setEditor(undefined)
      await list.refetch()
    },
  })
  const open = (item: Editor["item"], mode: Editor["mode"]) => {
    save.reset()
    setMessage("")
    setEditor({ item, mode, key: crypto.randomUUID() })
  }
  return (
    <main className="mx-auto grid max-w-2xl gap-5 px-5 py-10">
      <OwnerPrivacyMeta />
      <PageHeader
        title="My accommodation"
        description="Check your move, respond to offers and send receipts."
        actions={
          account && (
            <Button variant="outline" onClick={() => logout.mutate()} disabled={logout.isPending}>
              Sign out
            </Button>
          )
        }
      />
      {logout.isError && <ErrorAlert title="Sign out failed" onRetry={() => logout.mutate()} />}
      {session.isPending ? (
        <p role="status">Checking your account…</p>
      ) : session.error ? (
        <ErrorAlert title="Could not check your account" onRetry={() => void session.refetch()} />
      ) : !account ? (
        <Card>
          <CardHeader>
            <CardTitle>Sign in to your tenant account</CardTitle>
            <CardDescription>Use the email address on your tenancy.</CardDescription>
          </CardHeader>
          <CardPanel>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                login.mutate(new FormData(e.currentTarget))
              }}
            >
              <Field>
                <FieldLabel>Email address</FieldLabel>
                <Input name="email" type="email" autoComplete="email" required />
              </Field>
              <Field>
                <FieldLabel>Password</FieldLabel>
                <Input name="password" type="password" autoComplete="current-password" required />
              </Field>
              {login.isError && (
                <ErrorAlert title="Unable to sign in" message={messageFor(login.error)} />
              )}
              <Button type="submit" disabled={login.isPending}>
                Sign in
              </Button>
            </form>
          </CardPanel>
        </Card>
      ) : !account.emailVerified ? (
        <ErrorAlert
          title="Verify your email with the agency before accessing your tenancy."
          variant="warning"
        />
      ) : list.isError ? (
        <ErrorAlert
          title="Unable to load accommodation"
          message={messageFor(list.error)}
          onRetry={() => void list.refetch()}
        />
      ) : list.isPending ? (
        <p role="status">Loading accommodation…</p>
      ) : (
        <>
          {message && (
            <p className="rounded-lg bg-muted p-3 text-sm" role="status">
              {message}
            </p>
          )}
          {!list.data.length && (
            <Card>
              <CardHeader>
                <CardTitle>No active moves</CardTitle>
                <CardDescription>
                  Contact your property manager if you are expecting an update.
                </CardDescription>
              </CardHeader>
            </Card>
          )}
          {list.data.map((item) => (
            <Card key={item.id}>
              <CardHeader>
                <CardDescription>{item.reference}</CardDescription>
                <CardTitle>{item.address}</CardTitle>
                <Badge variant="info">{humanise(item.status)}</Badge>
              </CardHeader>
              <CardPanel className="grid gap-4 text-sm">
                {item.unit && item.checkInDate && item.checkoutDate && (
                  <div>
                    <p className="font-medium">{item.unit}</p>
                    <p>
                      {day(item.checkInDate)} to {day(item.checkoutDate)}
                    </p>
                  </div>
                )}
                <p>Current rent reduction {item.rentAbatementBps / 100}%</p>
                {item.agreementSigned && <p>Agreement signed</p>}
                {item.returnDate && <p>Return date {day(item.returnDate)}</p>}
                {item.offer && (
                  <div className="grid gap-2 rounded-xl bg-muted p-4">
                    <h2 className="font-semibold">Accommodation offer</h2>
                    <p>{item.offer.unit}</p>
                    <p>
                      {day(item.offer.checkInDate)} to {day(item.offer.checkoutDate)}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => open(item, "accept")}>Accept</Button>
                      <Button variant="outline" onClick={() => open(item, "decline")}>
                        Decline
                      </Button>
                    </div>
                  </div>
                )}
                {item.canClaim && (
                  <Button variant="outline" onClick={() => open(item, "receipt")}>
                    Submit a receipt
                  </Button>
                )}
              </CardPanel>
            </Card>
          ))}
          {editor && (
            <CaseActionForm
              key={editor.key}
              title={titles[editor.mode]}
              description={
                editor.mode === "receipt"
                  ? "Send a receipt for an agreed expense."
                  : (editor.item.offer?.unit ?? editor.item.address)
              }
              fields={
                editor.mode === "receipt"
                  ? receiptFields
                  : editor.mode === "decline"
                    ? [decline]
                    : []
              }
              pending={save.isPending}
              {...(save.isError ? { error: messageFor(save.error) } : {})}
              submitLabel={titles[editor.mode]}
              onCancel={() => setEditor(undefined)}
              onSubmit={(data) => save.mutate(data)}
            />
          )}
        </>
      )}
    </main>
  )
}
const requests = {
  authorisation: "Approve the accommodation budget",
  extension: "Review the longer stay",
  consent: "Confirm temporary accommodation",
  offer: "Review your accommodation offer",
}
export function DecantReplyScreen({ token }: { token: string }) {
  useDocumentTitle("Accommodation request")
  const [accept, setAccept] = useState<boolean>()
  const [requestKey] = useState(() => crypto.randomUUID())
  const view = useQuery({
    queryKey: ["decant", "reply", requestKey],
    queryFn: () => rpc.decants((c) => c["decant.publicView"]({ token })),
    gcTime: 0,
    retry: false,
  })
  const send = useMutation({
    mutationFn: async (data: FormData) => {
      const reply = Schema.decodeUnknownSync(Reply)({
        accept,
        name: value(data, "name"),
        reason: value(data, "reason") || null,
      })
      return rpc.decants((c) => c["decant.publicReply"]({ token, reply }))
    },
  })
  const details = view.data
  return (
    <main className="mx-auto grid max-w-xl gap-5 px-5 py-12">
      <OwnerPrivacyMeta />
      <PageHeader title="Accommodation request" />
      {send.isSuccess ? (
        <Card>
          <CardHeader>
            <CardTitle>Reply received</CardTitle>
            <CardDescription>
              Your reply has been recorded. The agency will confirm the next steps.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : view.isError ? (
        <ErrorAlert
          title="We could not open this request"
          message={messageFor(view.error)}
          onRetry={() => void view.refetch()}
        />
      ) : !details ? (
        <p role="status">Checking this link…</p>
      ) : (
        <Card>
          <CardHeader>
            <CardDescription>{details.reference}</CardDescription>
            <CardTitle>{requests[details.kind]}</CardTitle>
          </CardHeader>
          <CardPanel className="space-y-4 text-sm">
            <p>{details.address}</p>
            {details.unit && <p className="font-medium">{details.unit}</p>}
            {details.checkInDate && (
              <p>
                From {day(details.checkInDate)}
                {details.checkoutDate && " to " + day(details.checkoutDate)}
              </p>
            )}
            {details.requestedCapPence !== null && (
              <p>
                Total budget requested <strong>{pounds(details.requestedCapPence)}</strong>
              </p>
            )}
            <p>Rent reduction {details.rentAbatementBps / 100}%</p>
            <p className="text-muted-foreground">
              This link can be used once and expires on {day(details.expiresAt)}.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setAccept(true)}>Accept</Button>
              <Button variant="outline" onClick={() => setAccept(false)}>
                Decline
              </Button>
            </div>
            {accept !== undefined && (
              <CaseActionForm
                title={accept ? "Confirm acceptance" : "Decline request"}
                fields={accept ? [name] : [name, decline]}
                pending={send.isPending}
                {...(send.isError ? { error: messageFor(send.error) } : {})}
                onCancel={() => {
                  send.reset()
                  setAccept(undefined)
                }}
                submitLabel="Send reply"
                onSubmit={(data) => send.mutate(data)}
              />
            )}
          </CardPanel>
        </Card>
      )}
    </main>
  )
}
