import { createFileRoute } from "@tanstack/react-router"

import { VerifyEmailScreen } from "../../screens/auth"

export const Route = createFileRoute("/_auth/verify-email")({
  validateSearch: ({ email }: { email?: unknown }): { email: string } => ({
    email: typeof email === "string" ? email : "",
  }),
  component: function VerifyEmailRouteView() {
    const { email } = Route.useSearch()
    return <VerifyEmailScreen email={email} />
  },
})
