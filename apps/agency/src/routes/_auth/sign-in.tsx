import { createFileRoute } from "@tanstack/react-router"

import { SignInScreen } from "../../screens/auth"

export const Route = createFileRoute("/_auth/sign-in")({
  component: SignInScreen,
})
