import { createFileRoute } from "@tanstack/react-router"

import { SignUpScreen } from "../../screens/auth"

export const Route = createFileRoute("/_auth/sign-up")({
  component: SignUpScreen,
})
