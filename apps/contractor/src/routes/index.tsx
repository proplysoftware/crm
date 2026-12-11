import { createFileRoute } from "@tanstack/react-router"

import { ContractorPortalScreen } from "../screens/contractor-portal"

export const Route = createFileRoute("/")({
  component: ContractorPortalScreen,
})
