import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Navigate, useNavigate } from "@tanstack/react-router"
import { type FormEvent, useState } from "react"

import { Button } from "@proply/ui/components/button"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { Spinner } from "@proply/ui/components/spinner"

import { workspaceStatusQuery } from "../lib/auth"
import { rpc } from "../lib/rpc"
import { FullPageStatus } from "./auth"
import { FORM_LIMITS } from "./instructions/shared/config"
import { describeError, isUnauthenticated } from "./instructions/shared/errors"
import { workspaceQuery } from "./instructions/shared/queries"

interface SetupDraft {
  organisationName: string
  branchName: string
  brandName: string
  branchPhone: string
  branchEmail: string
}

const EMPTY_DRAFT: SetupDraft = {
  organisationName: "",
  branchName: "",
  brandName: "",
  branchPhone: "",
  branchEmail: "",
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function optional(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

export function FirstRunScreen() {
  const status = useQuery(workspaceStatusQuery)

  if (status.isPending) {
    return (
      <FullPageStatus>
        <div className="flex items-center justify-center gap-2 text-muted-foreground text-sm">
          <Spinner className="size-4" />
          Checking your account
        </div>
      </FullPageStatus>
    )
  }

  if (status.isError) {
    if (isUnauthenticated(status.error)) return <Navigate replace to="/sign-in" />
    const error = describeError(status.error)
    return (
      <FullPageStatus>
        <ErrorAlert
          message={error.message}
          onRetry={() => void status.refetch()}
          title="Could not check your account"
        />
      </FullPageStatus>
    )
  }

  if (status.data.hasWorkspace) return <Navigate replace to="/" />

  return <WorkspaceSetupForm />
}

function WorkspaceSetupForm() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<SetupDraft>(EMPTY_DRAFT)
  const [brandTouched, setBrandTouched] = useState(false)
  const [invalid, setInvalid] = useState<string | null>(null)

  const bootstrap = useMutation({
    mutationFn: (input: SetupDraft) =>
      rpc.setup((client) =>
        client.WorkspaceBootstrap({
          organisationName: input.organisationName.trim(),
          branchName: input.branchName.trim(),
          brandName: input.brandName.trim(),
          branchPhone: optional(input.branchPhone),
          branchEmail: optional(input.branchEmail),
        }),
      ),
    onSuccess: async (workspace) => {
      queryClient.setQueryData(workspaceQuery.queryKey, workspace)
      queryClient.setQueryData(workspaceStatusQuery.queryKey, { hasWorkspace: true })
      await navigate({ to: "/" })
    },
    onError: (failure) => {
      if (describeError(failure).kind === "Conflict") {
        void queryClient.invalidateQueries({ queryKey: workspaceStatusQuery.queryKey })
      }
    },
  })

  const update = (key: keyof SetupDraft, value: string) => {
    setDraft((current) => {
      const next = { ...current, [key]: value }
      if (key === "organisationName" && !brandTouched) next.brandName = value
      return next
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!draft.organisationName.trim() || !draft.branchName.trim() || !draft.brandName.trim()) {
      setInvalid("Fill in the organisation, branch and brand names.")
      return
    }
    const email = draft.branchEmail.trim()
    if (email !== "" && !EMAIL_PATTERN.test(email)) {
      setInvalid("Enter a valid branch email or leave it blank.")
      return
    }
    setInvalid(null)
    bootstrap.mutate(draft)
  }

  const error = bootstrap.isError ? describeError(bootstrap.error) : null

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-6 py-10 text-foreground">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-balance font-heading font-semibold text-xl tracking-tight">
            Set up your agency
          </h1>
          <p className="text-pretty text-muted-foreground text-sm">
            You can add more branches, brands and staff later in settings.
          </p>
        </div>

        <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
          <Field>
            <FieldLabel>Organisation name</FieldLabel>
            <Input
              autoFocus
              maxLength={FORM_LIMITS.shortText}
              onChange={(event) => update("organisationName", event.target.value)}
              placeholder="Harbour Homes Ltd"
              required
              value={draft.organisationName}
            />
          </Field>
          <Field>
            <FieldLabel>Brand name</FieldLabel>
            <Input
              maxLength={FORM_LIMITS.shortText}
              onChange={(event) => {
                setBrandTouched(true)
                update("brandName", event.target.value)
              }}
              placeholder="Harbour Homes"
              required
              value={draft.brandName}
            />
            <FieldDescription>Shown to owners on packs and proposals.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>First branch</FieldLabel>
            <Input
              maxLength={FORM_LIMITS.shortText}
              onChange={(event) => update("branchName", event.target.value)}
              placeholder="High Street"
              required
              value={draft.branchName}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Branch phone</FieldLabel>
              <Input
                autoComplete="tel"
                onChange={(event) => update("branchPhone", event.target.value)}
                type="tel"
                value={draft.branchPhone}
              />
            </Field>
            <Field>
              <FieldLabel>Branch email</FieldLabel>
              <Input
                autoComplete="email"
                onChange={(event) => update("branchEmail", event.target.value)}
                type="email"
                value={draft.branchEmail}
              />
            </Field>
          </div>

          {invalid && <ErrorAlert title={invalid} variant="warning" />}
          {error && <ErrorAlert message={error.message} title={error.title} />}

          <Button className="w-full" loading={bootstrap.isPending} type="submit">
            Create workspace
          </Button>
        </form>
      </div>
    </div>
  )
}
