"use client"

import type { PortalInfo } from "@proply/contracts/compliance"
import { Alert, AlertDescription } from "./alert"
import { Card, CardPanel } from "./card"
import { PageHeader } from "./page-header"
import {
  ComplianceForm,
  ComplianceNote,
  ComplianceField,
  InspectionFields,
} from "./compliance-form"
import { useState } from "react"

interface Props {
  info: PortalInfo | null
  pending: boolean
  submitted: boolean
  error: string | null
  onSubmit: (form: FormData) => void
}
export function CompliancePortal({ info, pending, submitted, error, onSubmit }: Props) {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-5 px-5 py-12 text-sm">
      <PageHeader
        title={info?.definition.label ?? "Property compliance"}
        description={info?.address}
      />
      <Card>
        <CardPanel className="grid gap-4">
          {submitted ? (
            <p role="status">
              {info?.purpose === "approval"
                ? "Your decision has been recorded."
                : "Your report has been sent for review."}
            </p>
          ) : info ? (
            <>
              <p className="text-muted-foreground">Due {info.dueDate}</p>
              {info.reason && (
                <Alert>
                  <AlertDescription>Correction requested — {info.reason}</AlertDescription>
                </Alert>
              )}
              {info.canUpload ? (
                <ComplianceForm
                  title="Submit a report"
                  onSubmit={onSubmit}
                  pending={pending}
                  action="upload"
                  submit="Send for review"
                >
                  <InspectionFields definition={info.definition} />
                </ComplianceForm>
              ) : info.purpose === "approval" ? (
                <ComplianceForm
                  title={
                    "Proposed cost " +
                    new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(
                      (info.estimatePence ?? 0) / 100,
                    )
                  }
                  onSubmit={onSubmit}
                  pending={pending}
                  submit="Approve cost"
                  alternate="Decline"
                >
                  <ComplianceNote
                    label="Confirm your decision and give your name"
                    name="evidence"
                  />
                </ComplianceForm>
              ) : info.purpose === "tenant" ? (
                <ComplianceForm
                  title={info.documentName ?? "Document available"}
                  onSubmit={onSubmit}
                  pending={pending}
                  submit="Download"
                  action="download"
                >
                  <p className="col-span-full text-muted-foreground">
                    Downloading this document records its delivery to you.
                  </p>
                </ComplianceForm>
              ) : (
                <p>Contact your property manager about this inspection.</p>
              )}
            </>
          ) : (
            <p>
              {pending
                ? "Checking your link…"
                : "Open the latest secure link sent by your property manager."}
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive-foreground">
              {error}
            </p>
          )}
        </CardPanel>
      </Card>
    </main>
  )
}

export function ComplianceLinkEntry() {
  const [invalid, setInvalid] = useState(false)
  return (
    <Card>
      <CardPanel>
        <ComplianceForm
          title="Open a property compliance link"
          submit="Open link"
          pending={false}
          onSubmit={(form) => {
            const input = String(form.get("link") ?? "").trim()
            const url = URL.canParse(input) ? new URL(input) : null
            if (!url || url.pathname !== "/compliance" || !/^#[a-z0-9_-]+$/i.test(url.hash)) {
              setInvalid(true)
              return
            }
            window.location.assign("/compliance" + url.hash)
          }}
        >
          <p className="col-span-full text-muted-foreground">
            Paste the private link your property manager sent you to view the request or document.
          </p>
          <div className="col-span-full">
            <ComplianceField name="link" label="Secure link" type="url" autoComplete="off" />
          </div>
          {invalid && (
            <p className="col-span-full text-destructive-foreground" role="alert">
              Use the full link from your message.
            </p>
          )}
        </ComplianceForm>
      </CardPanel>
    </Card>
  )
}
