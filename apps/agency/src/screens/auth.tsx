import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Navigate, useNavigate } from "@tanstack/react-router"
import type React from "react"

import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { ForgotPassword } from "@proply/ui/components/forgot-password"
import { SignIn } from "@proply/ui/components/sign-in"
import { SignUp } from "@proply/ui/components/sign-up"
import { Spinner } from "@proply/ui/components/spinner"
import { VerifyEmail } from "@proply/ui/components/verify-email"

import { AUTH_LIMITS, signInWithEmail, signUpWithEmail, workspaceStatusQuery } from "../lib/auth"
import { describeError, isUnauthenticated } from "./instructions/shared/errors"

const AUTH_PAGE_CLASS = "h-dvh"

const PASSKEY_UNAVAILABLE = {
  ok: false,
  error: "Passkeys are not set up yet. Use your email and password.",
} as const

export function SignInScreen() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <SignIn
      className={AUTH_PAGE_CLASS}
      defaultEmail=""
      product="Proply"
      onForgotPassword={() => void navigate({ to: "/forgot-password" })}
      onPasskey={async () => PASSKEY_UNAVAILABLE}
      onSignIn={async (email, password) => {
        const result = await signInWithEmail(email, password)
        if (result.ok) {
          await queryClient.invalidateQueries({ queryKey: workspaceStatusQuery.queryKey })
          void navigate({ to: "/" })
        }
        return result
      }}
      onSignUp={() => void navigate({ to: "/sign-up" })}
    />
  )
}

export function SignUpScreen() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <SignUp
      className={AUTH_PAGE_CLASS}
      minLength={AUTH_LIMITS.passwordMinLength}
      product="Proply"
      onSignIn={() => void navigate({ to: "/sign-in" })}
      onSignUp={async ({ name, email, password }) => {
        const result = await signUpWithEmail(name, email, password)
        if (result.ok) {
          await queryClient.invalidateQueries({ queryKey: workspaceStatusQuery.queryKey })
          void navigate({ to: "/onboarding" })
        }
        return result
      }}
    />
  )
}

export function VerifyEmailScreen({ email }: { email: string }) {
  const navigate = useNavigate()
  return (
    <VerifyEmail
      className={AUTH_PAGE_CLASS}
      email={email}
      onChangeEmail={() => void navigate({ to: "/sign-up" })}
      onContinue={() => void navigate({ to: "/" })}
    />
  )
}

export function ForgotPasswordScreen() {
  const navigate = useNavigate()
  return (
    <ForgotPassword
      className={AUTH_PAGE_CLASS}
      onSignIn={() => void navigate({ to: "/sign-in" })}
    />
  )
}

export function FullPageStatus({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-md">{children}</div>
    </div>
  )
}

export function RequireWorkspace({ children }: { children: React.ReactNode }) {
  const status = useQuery(workspaceStatusQuery)

  if (status.isPending) {
    return (
      <FullPageStatus>
        <div className="flex items-center justify-center gap-2 text-muted-foreground text-sm">
          <Spinner className="size-4" />
          Loading your workspace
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
          title="Could not load your workspace"
        />
      </FullPageStatus>
    )
  }

  if (!status.data.hasWorkspace) return <Navigate replace to="/onboarding" />

  return children
}
