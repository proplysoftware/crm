import { createFileRoute } from "@tanstack/react-router"

import { ForgotPasswordScreen } from "../../screens/auth"

export const Route = createFileRoute("/_auth/forgot-password")({
  component: ForgotPasswordScreen,
})
