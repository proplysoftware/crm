import { createFileRoute } from "@tanstack/react-router"

import { ResidentPortalScreen } from "../screens/resident-portal"

export const Route = createFileRoute("/")({
  component: ResidentPortalScreen,
})
