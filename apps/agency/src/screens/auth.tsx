import { useNavigate } from "@tanstack/react-router"

import { ForgotPassword } from "@proply/ui/components/forgot-password"
import { SignIn } from "@proply/ui/components/sign-in"
import { SignUp } from "@proply/ui/components/sign-up"
import { VerifyEmail } from "@proply/ui/components/verify-email"

const AUTH_PAGE_CLASS = "h-dvh"

export function SignInScreen() {
  const navigate = useNavigate()
  return (
    <SignIn
      className={AUTH_PAGE_CLASS}
      defaultEmail=""
      product="Proply"
      onForgotPassword={() => void navigate({ to: "/forgot-password" })}
      onSignUp={() => void navigate({ to: "/sign-up" })}
    />
  )
}

export function SignUpScreen() {
  const navigate = useNavigate()
  return (
    <SignUp
      className={AUTH_PAGE_CLASS}
      product="Proply"
      onSignIn={() => void navigate({ to: "/sign-in" })}
      onSignUp={async ({ email }) => {
        await navigate({ to: "/verify-email", search: { email } })
        return { ok: true }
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
      onContinue={() => void navigate({ to: "/sales/properties" })}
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
