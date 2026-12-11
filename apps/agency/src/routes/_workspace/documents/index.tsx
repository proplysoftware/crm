import { createFileRoute } from "@tanstack/react-router"

import { DocumentsVaultRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/documents/")({
  component: DocumentsVaultRouteView,
})
