import { createFileRoute } from "@tanstack/react-router"

import { FirstRunScreen } from "../../screens/onboarding"

export const Route = createFileRoute("/_onboarding/onboarding")({
  component: FirstRunScreen,
})
