import { createFileRoute } from "@tanstack/react-router"

import { PlaceholderSectionView } from "../../screens/workspace"

export const Route = createFileRoute("/_workspace/$")({
  component: PlaceholderSectionView,
})
