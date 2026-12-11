import { createFileRoute } from "@tanstack/react-router"

import { PackTemplatesScreen } from "../../../screens/appraisal-settings/pack-templates"

export const Route = createFileRoute("/_workspace/settings/appraisal-pack-templates")({
  component: PackTemplatesScreen,
})
